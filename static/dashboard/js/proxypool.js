// Proxy Pool management (admin only)

let proxyPoolEntries = [];
let proxyPoolRendered = null; // JSON of the entries currently in the table
let proxyPoolEditingId = null;
let proxyPoolDeletingId = null;

document.addEventListener('DOMContentLoaded', function() {
  $('#proxyPoolEnabledToggle').checkbox();

  $('#addProxyPoolButton').on('click', function() {
    openProxyPoolModal(null);
  });

  $('#modalDeleteProxyPoolEntry').modal({
    closable: true,
    onApprove: function() {
      deleteProxyPoolEntry(proxyPoolDeletingId);
    }
  });
});

// Errors are shown inline (in the form or above the pool table), not as toasts.
function setProxyPoolError(selector, message) {
  if (message) {
    $(selector).text(message).removeClass('hidden');
  } else {
    $(selector).text('').addClass('hidden');
  }
}

async function proxyPoolRequest(method, path, body) {
  const admintoken = getLocalStorageItem('admintoken');
  const myHeaders = new Headers();
  myHeaders.append('authorization', admintoken);
  myHeaders.append('Content-Type', 'application/json');
  const res = await fetch(baseUrl + path, {
    method: method,
    headers: myHeaders,
    body: body ? JSON.stringify(body) : undefined
  });
  return res.json();
}

async function loadProxyPool() {
  try {
    const result = await proxyPoolRequest('GET', '/admin/proxy-pool');
    if (result.success === true) {
      proxyPoolEntries = result.data || [];
      // The list refreshes every few seconds; only rebuild the table when the
      // data changed so buttons are not replaced under the admin's cursor.
      const snapshot = JSON.stringify(proxyPoolEntries);
      if (snapshot !== proxyPoolRendered) {
        proxyPoolRendered = snapshot;
        renderProxyPool();
      }
    }
  } catch (error) {
    console.error('Failed to load proxy pool:', error);
  }
}

function getProxyPoolEntry(id) {
  return proxyPoolEntries.find(entry => entry.id === id) || null;
}

function proxyPoolEntryName(id) {
  const entry = getProxyPoolEntry(id);
  return entry ? (entry.label || entry.proxy_url) : 'pool';
}

function renderProxyPool() {
  // Instance rows and cards may render before the pool is loaded; fill in names.
  $('.proxy-pool-name').each(function() {
    $(this).text(proxyPoolEntryName($(this).data('proxy-pool-id')));
  });

  const tableBody = $('#proxy-pool-body');
  tableBody.empty();

  if (proxyPoolEntries.length === 0) {
    tableBody.append('<tr><td class="table-empty-cell" colspan="5">No hay proxies en el pool. Las instancias se conectan con su propio proxy o directamente.</td></tr>');
    return;
  }

  proxyPoolEntries.forEach((entry) => {
    const percent = Math.min(100, Math.round(entry.assigned_count / entry.max_devices * 100));
    const full = entry.assigned_count >= entry.max_devices;
    const row = `
      <tr id="proxy-pool-row-${entry.id}">
        <td>${escapeHtml(entry.label || '-')}</td>
        <td class="proxy-url-cell"><code>${escapeHtml(entry.proxy_url)}</code></td>
        <td class="proxy-usage-cell">
          <div class="ui tiny ${full ? 'orange' : 'teal'} progress proxy-usage-progress" data-percent="${percent}">
            <div class="bar proxy-usage-bar"></div>
          </div>
          <span class="proxy-usage-text">${entry.assigned_count} / ${entry.max_devices}${full ? ' (lleno)' : ''}</span>
        </td>
        <td>
          <div class="ui ${entry.enabled ? 'green' : 'grey'} horizontal label">${entry.enabled ? 'Activo' : 'Inactivo'}</div>
        </td>
        <td>
          <button class="ui primary button dashboard-button" onclick="openProxyPoolModal('${entry.id}')">
            <i class="edit icon"></i> Editar
          </button>
          <button class="ui ${entry.enabled ? 'grey' : 'green'} button dashboard-button" onclick="toggleProxyPoolEntry('${entry.id}')">
            <i class="${entry.enabled ? 'pause' : 'play'} icon"></i> ${entry.enabled ? 'Desactivar' : 'Activar'}
          </button>
          <button class="ui negative button dashboard-button" onclick="confirmDeleteProxyPoolEntry('${entry.id}')" ${entry.assigned_count > 0 ? 'disabled title="Primero libera las instancias asignadas"' : ''}>
            <i class="trash alternate icon"></i> Eliminar
          </button>
        </td>
      </tr>
    `;
    tableBody.append(row);
    $('#proxy-pool-row-' + entry.id + ' .proxy-usage-bar').css('width', percent + '%');
  });
}

function openProxyPoolModal(id) {
  const entry = id ? getProxyPoolEntry(id) : null;
  proxyPoolEditingId = entry ? entry.id : null;

  setProxyPoolError('#proxyPoolFormError', '');
  $('#proxyPoolModalTitle').text(entry ? 'Editar proxy' : 'Agregar proxy');
  $('#proxyPoolLabel').val(entry ? entry.label : '');
  // The API never returns the proxy password, so editing starts from an empty
  // field and the URL is only sent when the admin types a new one.
  $('#proxyPoolUrl').val('');
  $('#proxyPoolUrl').attr('placeholder', entry ? entry.proxy_url : 'socks5://usuario:clave@203.0.113.10:1080 o http://203.0.113.10:3128');
  $('#proxyPoolUrlHelp').text(entry
    ? 'Déjalo vacío para conservar la URL actual. Una URL nueva se aplicará en la próxima conexión.'
    : 'Solo se admiten proxies http:// y socks5://.');
  $('#proxyPoolUrl').closest('.field').toggleClass('required', !entry);
  $('#proxyPoolMaxDevices').val(entry ? entry.max_devices : 1);
  $('#proxyPoolMaxDevices').attr('min', entry ? Math.max(1, entry.assigned_count) : 1);
  $('#proxyPoolEnabledToggle').checkbox(entry && !entry.enabled ? 'uncheck' : 'check');

  $('#modalProxyPoolEntry').modal({
    onApprove: function() {
      saveProxyPoolEntry();
      return false;
    }
  }).modal('show');
}

async function saveProxyPoolEntry() {
  const label = $('#proxyPoolLabel').val().trim();
  const proxyUrl = $('#proxyPoolUrl').val().trim();
  const maxDevices = parseInt($('#proxyPoolMaxDevices').val(), 10);
  const enabled = $('#proxyPoolEnabled').is(':checked');

  if (!proxyPoolEditingId && !proxyUrl) {
    setProxyPoolError('#proxyPoolFormError', 'La URL del proxy es obligatoria');
    return;
  }
  if (proxyUrl && !/^(http|socks5):\/\/.+/.test(proxyUrl)) {
    setProxyPoolError('#proxyPoolFormError', 'La URL del proxy debe comenzar con http:// o socks5://');
    return;
  }
  if (!Number.isInteger(maxDevices) || maxDevices < 1) {
    setProxyPoolError('#proxyPoolFormError', 'El máximo de dispositivos debe ser al menos 1');
    return;
  }

  const payload = { label: label, max_devices: maxDevices, enabled: enabled };
  if (proxyUrl) {
    payload.proxy_url = proxyUrl;
  }

  try {
    const result = proxyPoolEditingId
      ? await proxyPoolRequest('PUT', '/admin/proxy-pool/' + proxyPoolEditingId, payload)
      : await proxyPoolRequest('POST', '/admin/proxy-pool', payload);
    if (result.success === true) {
      $('#modalProxyPoolEntry').modal('hide');
      setProxyPoolError('#proxyPoolError', '');
      loadProxyPool();
    } else {
      setProxyPoolError('#proxyPoolFormError', result.error || 'No se pudo guardar el proxy');
    }
  } catch (error) {
    setProxyPoolError('#proxyPoolFormError', 'No se pudo guardar el proxy');
    console.error('Proxy pool save error:', error);
  }
}

async function toggleProxyPoolEntry(id) {
  const entry = getProxyPoolEntry(id);
  if (!entry) return;
  try {
    const result = await proxyPoolRequest('PUT', '/admin/proxy-pool/' + id, { enabled: !entry.enabled });
    if (result.success === true) {
      setProxyPoolError('#proxyPoolError', '');
      loadProxyPool();
    } else {
      setProxyPoolError('#proxyPoolError', result.error || 'No se pudo actualizar el proxy');
    }
  } catch (error) {
    setProxyPoolError('#proxyPoolError', 'No se pudo actualizar el proxy');
  }
}

function confirmDeleteProxyPoolEntry(id) {
  const entry = getProxyPoolEntry(id);
  if (!entry) return;
  proxyPoolDeletingId = id;
  $('#deleteProxyPoolLabel').text(entry.label || entry.proxy_url);
  $('#modalDeleteProxyPoolEntry').modal('show');
}

async function deleteProxyPoolEntry(id) {
  if (!id) return;
  try {
    const result = await proxyPoolRequest('DELETE', '/admin/proxy-pool/' + id);
    if (result.success === true) {
      setProxyPoolError('#proxyPoolError', '');
      loadProxyPool();
    } else {
      setProxyPoolError('#proxyPoolError', result.error || 'No se pudo eliminar el proxy');
    }
  } catch (error) {
    setProxyPoolError('#proxyPoolError', 'No se pudo eliminar el proxy');
  }
  proxyPoolDeletingId = null;
}

async function releaseProxyPool(userId) {
  try {
    const result = await proxyPoolRequest('POST', '/admin/users/' + userId + '/proxy-pool/release');
    if (result.success === true) {
      loadProxyPool();
      updateAdmin();
    } else {
      console.error('Failed to release proxy:', result.error);
    }
  } catch (error) {
    console.error('Failed to release proxy:', error);
  }
}

// Short description of an instance's proxy for the instances table and card.
function instanceProxyLabel(instance) {
  if (instance.proxy_pool_id) {
    const name = proxyPoolEntryName(instance.proxy_pool_id);
    return `<div class="ui teal horizontal label" title="Asignado desde el pool de proxies"><i class="sitemap icon"></i><span class="proxy-pool-name" data-proxy-pool-id="${instance.proxy_pool_id}">${escapeHtml(name)}</span></div>`;
  }
  if (instance.proxy_config && instance.proxy_config.enabled) {
    return '<div class="ui blue horizontal label" title="Proxy configurado en la instancia">Personalizado</div>';
  }
  return '<span style="color: #888;">None</span>';
}
