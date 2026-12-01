(() => {
  const $ = (id) => document.getElementById(id);
  const installButton = $('install-button');
  const blocked = $('installer-blocked');
  const statusText = $('firmware-status');
  const statusLight = $('status-light');
  const blockedMessage = $('blocked-message');
  const actionTitle = $('action-title');
  const actionDescription = $('action-description');
  const portSelect = $('usb-port-select');
  const choosePortButton = $('choose-port-button');
  const refreshPortsButton = $('refresh-ports-button');
  const portState = $('usb-port-state');
  const portDetail = $('usb-port-detail');
  const portHelp = $('usb-port-help');
  const networkForm = $('network-config-form');
  const wifiSsidInput = $('wifi-ssid');
  const wifiPasswordInput = $('wifi-password');
  const backendHostInput = $('backend-host');
  const backendPortInput = $('backend-port');
  const saveNetworkButton = $('save-network-button');
  const networkConfigState = $('network-config-state');
  const networkConfigStatus = $('network-config-status');

  let authorizedPorts = [];
  let selectedPort = null;
  let firmwareReady = false;
  let firmwareManifestUrl = null;
  let serialSupported = 'serial' in navigator;
  let secure = window.isSecureContext || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  let installInProgress = false;
  let selectedByChooser = false;

  const hex = (value) => `0x${Number(value).toString(16).toUpperCase().padStart(4, '0')}`;

  function describePort(port, index = 0) {
    const info = port.getInfo ? port.getInfo() : {};
    const vid = info.usbVendorId;
    const pid = info.usbProductId;
    let maker = 'USB Serial Device';
    if (vid === 0x303A) maker = 'Espressif USB Serial / JTAG';
    else if (vid === 0x10C4) maker = 'Silicon Labs USB UART';
    else if (vid === 0x1A86) maker = 'WCH USB UART';
    else if (vid === 0x0403) maker = 'FTDI USB UART';
    const ids = (vid || pid) ? ` · VID ${vid ? hex(vid) : '—'} / PID ${pid ? hex(pid) : '—'}` : '';
    return { label: `Port ${index + 1} — ${maker}${ids}`, detail: `${maker}${ids}` };
  }

  function setFirmwareStatus(state, message) {
    statusText.textContent = message;
    statusLight.className = 'status-light' + (state === 'ready' ? ' ready' : state === 'bad' ? ' bad' : '');
  }

  function renderPortList() {
    const currentIndex = selectedPort ? authorizedPorts.indexOf(selectedPort) : -1;
    portSelect.innerHTML = '';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = authorizedPorts.length ? 'Pilih perangkat serial USB…' : 'Belum ada port yang diizinkan';
    portSelect.appendChild(placeholder);
    authorizedPorts.forEach((port, index) => {
      const option = document.createElement('option');
      option.value = String(index);
      option.textContent = describePort(port, index).label;
      portSelect.appendChild(option);
    });
    portSelect.value = currentIndex >= 0 ? String(currentIndex) : '';
  }

  function updatePortUi(state, message, helpText) {
    portState.textContent = state;
    portState.className = 'usb-state-pill' + (state === 'CONNECTED' || state === 'PORT SELECTED' ? ' ready' : state === 'USB DETECTED' || state === 'SAVED PORT' ? ' warn' : state === 'UNSUPPORTED' || state === 'HTTPS REQUIRED' || state === 'DISCONNECTED' ? ' bad' : '');
    portDetail.textContent = message;
    portDetail.className = 'usb-port-detail' + (state === 'CONNECTED' || state === 'PORT SELECTED' ? ' ready' : state === 'USB DETECTED' || state === 'SAVED PORT' ? ' warn' : state === 'UNSUPPORTED' || state === 'HTTPS REQUIRED' || state === 'DISCONNECTED' ? ' bad' : '');
    if (helpText) portHelp.textContent = helpText;
  }

  function updateActionArea() {
    const canInstall = secure && serialSupported && firmwareReady && !!selectedPort && !installInProgress;
    installButton.disabled = !canInstall;

    if (!secure) {
      actionTitle.textContent = 'Akses USB membutuhkan HTTPS';
      actionDescription.textContent = 'Buka website melalui HTTPS atau localhost agar browser dapat mengakses port USB.';
      blocked.hidden = false;
      blockedMessage.textContent = 'Web Serial hanya berjalan pada secure context seperti HTTPS atau localhost.';
    } else if (!serialSupported) {
      actionTitle.textContent = 'Gunakan Chrome atau Edge';
      actionDescription.textContent = 'Browser ini belum menyediakan Web Serial untuk memilih port perangkat.';
      blocked.hidden = false;
      blockedMessage.textContent = 'Gunakan Google Chrome atau Microsoft Edge versi terbaru di komputer desktop/laptop.';
    } else if (!firmwareReady) {
      actionTitle.textContent = selectedPort ? 'Port USB sudah dipilih' : 'Pilih port USB untuk Aluka';
      actionDescription.textContent = selectedPort ? 'Port tersimpan. Tombol instalasi akan aktif setelah firmware factory tersedia.' : 'Hubungkan XIAO ESP32-S3, lalu pilih port USB. Firmware akan dipasang setelah file factory tersedia.';
      blocked.hidden = false;
      blockedMessage.textContent = 'Firmware factory ESP32-S3 belum tersedia di folder site/firmware. Port USB bisa dipilih sekarang, tetapi proses flash belum dapat dimulai.';
    } else if (!selectedPort) {
      actionTitle.textContent = 'Pilih port USB untuk melanjutkan';
      actionDescription.textContent = 'Pilih perangkat serial XIAO ESP32-S3 pada bagian USB Device terlebih dahulu.';
      blocked.hidden = false;
      blockedMessage.textContent = 'Belum ada port USB yang dipilih. Klik “Pilih port USB” dan pilih perangkat XIAO ESP32-S3.';
    } else {
      actionTitle.textContent = 'Aluka siap dipasang';
      actionDescription.textContent = 'Port USB sudah dipilih. Mulai instalasi firmware untuk XIAO ESP32-S3.';
      blocked.hidden = true;
    }
    updateNetworkConfigUi();
  }

  function updateNetworkConfigUi() {
    const available = secure && serialSupported && !!selectedPort && !installInProgress;
    saveNetworkButton.disabled = !available;
    if (installInProgress) {
      networkConfigState.textContent = 'FLASH IN PROGRESS';
      networkConfigState.className = 'usb-state-pill warn';
      setNetworkStatus('Tunggu proses flash selesai sebelum mengirim konfigurasi jaringan.', 'warn');
    } else if (!secure || !serialSupported) {
      networkConfigState.textContent = 'UNAVAILABLE';
      networkConfigState.className = 'usb-state-pill bad';
      setNetworkStatus('Gunakan Chrome/Edge desktop melalui HTTPS atau localhost.', 'error');
    } else if (!selectedPort) {
      networkConfigState.textContent = 'WAITING FOR USB';
      networkConfigState.className = 'usb-state-pill';
      setNetworkStatus('Pilih port USB terlebih dahulu untuk mengaktifkan konfigurasi jaringan.', '');
    } else {
      networkConfigState.textContent = 'USB READY';
      networkConfigState.className = 'usb-state-pill ready';
      if (networkConfigStatus.textContent === 'Tunggu proses flash selesai sebelum mengirim konfigurasi jaringan.') {
        setNetworkStatus('Proses flash sudah berhenti. Bila Wi-Fi lama masih sama, tidak perlu kirim konfigurasi ulang.', '');
      } else if (!networkConfigStatus.classList.contains('ready') && !networkConfigStatus.classList.contains('error') && !networkConfigStatus.classList.contains('warn')) {
        setNetworkStatus('Isi Wi-Fi; backend laptop akan ditemukan otomatis. Lalu simpan ke Aluka.', '');
      }
    }
  }

  function setNetworkStatus(message, state = '') {
    networkConfigStatus.textContent = message;
    networkConfigStatus.className = 'network-config-status' + (state ? ` ${state}` : '');
  }

  function createSerialTextReader(reader) {
    const decoder = new TextDecoder();
    let pendingRead = reader.read();
    let textBuffer = '';

    return {
      async next(timeoutMs) {
        let timerId;
        const timeout = new Promise(resolve => {
          timerId = setTimeout(() => resolve({ timeout: true }), timeoutMs);
        });
        const result = await Promise.race([pendingRead, timeout]);
        clearTimeout(timerId);
        if (result.timeout) return result;
        if (result.done) return result;
        textBuffer += decoder.decode(result.value, { stream: true });
        if (textBuffer.length > 8192) textBuffer = textBuffer.slice(-4096);
        pendingRead = reader.read();
        return { ...result, text: textBuffer };
      },
      get text() { return textBuffer; },
      clear() { textBuffer = ''; }
    };
  }

  async function saveNetworkConfig(event) {
    event.preventDefault();
    if (!selectedPort || !secure || !serialSupported || installInProgress) {
      setNetworkStatus('Pilih port USB yang aktif terlebih dahulu.', 'error');
      return;
    }

    const ssid = wifiSsidInput.value;
    const password = wifiPasswordInput.value;
    const host = backendHostInput.value.trim();
    const port = Number(backendPortInput.value);
    const byteLength = value => new TextEncoder().encode(value).length;

    if (!ssid || byteLength(ssid) > 32) {
      setNetworkStatus('Nama Wi-Fi wajib diisi dan maksimal 32 byte.', 'error');
      wifiSsidInput.focus();
      return;
    }
    if ((password.length > 0 && byteLength(password) < 8) || byteLength(password) > 63) {
      setNetworkStatus('Password Wi-Fi harus kosong untuk jaringan terbuka atau 8–63 byte.', 'error');
      wifiPasswordInput.focus();
      return;
    }
    if (host !== 'AUTO') {
      setNetworkStatus('Mode backend otomatis harus tetap AUTO.', 'error');
      backendHostInput.focus();
      return;
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setNetworkStatus('Port backend harus berada antara 1 sampai 65535.', 'error');
      backendPortInput.focus();
      return;
    }

    saveNetworkButton.disabled = true;
    saveNetworkButton.textContent = 'Mengirim konfigurasi…';
    networkConfigState.textContent = 'CHECKING USB';
    networkConfigState.className = 'usb-state-pill warn';
    setNetworkStatus('Memastikan XIAO siap menerima konfigurasi melalui USB…', 'warn');

    let openedHere = false;
    let reader = null;
    let writer = null;
    let saved = false;
    let finished = false;
    try {
      if (!selectedPort.readable || !selectedPort.writable) {
        // Recover from a half-open SerialPort instead of attempting to lock a missing stream.
        try { await selectedPort.close(); } catch (_) {}
        await selectedPort.open({ baudRate: 115200, bufferSize: 8192 });
        openedHere = true;
      }

      reader = selectedPort.readable.getReader();
      writer = selectedPort.writable.getWriter();
      const serialText = createSerialTextReader(reader);
      const encoder = new TextEncoder();

      // Opening native USB CDC can reset some ESP32-S3 boards. Send repeated PINGs
      // until the firmware loop answers, so the configuration line is not lost at boot.
      setNetworkStatus('Menunggu Aluka siap di USB…', 'warn');
      const pingDeadline = Date.now() + 60000;
      let pongReceived = false;
      while (Date.now() < pingDeadline && !pongReceived) {
        await writer.write(encoder.encode('ALUKA_PING\n'));
        const remaining = Math.max(1, pingDeadline - Date.now());
        const result = await serialText.next(Math.min(1500, remaining));
        if (result.done) throw new Error('Koneksi USB terputus saat menunggu respons XIAO.');
        pongReceived = serialText.text.includes('ALUKA_PONG');
      }
      if (!pongReceived) {
        throw new Error('XIAO belum merespons melalui USB. Pastikan firmware ALUKA v3.54.2 sudah terpasang, lalu cabut-pasang USB dan pilih port kembali.');
      }

      serialText.clear();
      setNetworkStatus('Aluka siap. Mengirim konfigurasi Wi-Fi dan backend…', 'warn');
      const command = `ALUKA_CONFIG|${encodeURIComponent(ssid)}|${encodeURIComponent(password)}|${encodeURIComponent(host)}|${port}\n`;
      await writer.write(encoder.encode(command));
      writer.releaseLock();
      writer = null;

      const deadline = Date.now() + 40000;
      while (Date.now() < deadline) {
        const result = await serialText.next(Math.max(1, deadline - Date.now()));
        if (result.timeout) break;
        if (result.done) break;
        const received = serialText.text;
        if (received.includes('ALUKA_CONFIG_ERROR|')) {
          const errorLine = received.split(/\r?\n/).find(line => line.includes('ALUKA_CONFIG_ERROR|')) || 'ALUKA_CONFIG_ERROR';
          throw new Error(`XIAO menolak konfigurasi: ${errorLine.trim()}`);
        }
        if (received.includes('ALUKA_CONFIG_SAVED')) saved = true;
        const connected = received.match(/ALUKA_WIFI_CONNECTED\|([^\r\n]+)/);
        if (connected) {
          finished = true;
          networkConfigState.textContent = 'WIFI CONNECTED';
          networkConfigState.className = 'usb-state-pill ready';
          setNetworkStatus(`Konfigurasi tersimpan. Aluka terhubung ke Wi-Fi. IP Aluka: ${connected[1].trim()}`, 'ready');
          wifiPasswordInput.value = '';
          break;
        }
        if (received.includes('ALUKA_WIFI_FAILED')) {
          finished = true;
          networkConfigState.textContent = 'WIFI FAILED';
          networkConfigState.className = 'usb-state-pill bad';
          setNetworkStatus('Konfigurasi tersimpan, tetapi Aluka gagal tersambung. Periksa SSID/password dan coba lagi.', 'error');
          break;
        }
      }

      if (!finished) {
        if (saved) {
          networkConfigState.textContent = 'CONFIG SAVED';
          networkConfigState.className = 'usb-state-pill warn';
          setNetworkStatus('Pengaturan sudah tersimpan di XIAO, tetapi status Wi-Fi belum terkonfirmasi. Periksa jaringan dan coba lagi bila perlu.', 'warn');
          finished = true;
        } else {
          throw new Error('Tidak menerima konfirmasi konfigurasi dari XIAO. Coba pilih ulang port USB dan kirim kembali.');
        }
      }
    } catch (error) {
      console.error('USB network provisioning failed:', error);
      networkConfigState.textContent = 'CONFIG ERROR';
      networkConfigState.className = 'usb-state-pill bad';
      setNetworkStatus(error?.message || 'Gagal mengirim konfigurasi jaringan.', 'error');
    } finally {
      try { if (writer) writer.releaseLock(); } catch (_) {}
      try { if (reader) { await reader.cancel(); reader.releaseLock(); } } catch (_) {}
      if (openedHere) {
        try { await selectedPort.close(); } catch (closeError) { console.warn('Serial close:', closeError); }
      }
      saveNetworkButton.textContent = 'Simpan konfigurasi ke Aluka ↗';
      saveNetworkButton.disabled = !(secure && serialSupported && !!selectedPort && !installInProgress);
    }
  }

  async function refreshAuthorizedPorts() {
    if (!serialSupported) return;
    try {
      authorizedPorts = await navigator.serial.getPorts();
      if (selectedPort && !authorizedPorts.includes(selectedPort)) authorizedPorts.push(selectedPort);
      renderPortList();
      if (!selectedPort) {
        updatePortUi('NOT SELECTED', 'Belum ada port USB yang dipilih.', 'Sambungkan XIAO ESP32-S3 dengan kabel USB-C data, lalu klik “Pilih port USB”.');
      } else {
        const idx = authorizedPorts.indexOf(selectedPort);
        const info = describePort(selectedPort, Math.max(0, idx));
        updatePortUi(selectedByChooser ? 'CONNECTED' : 'PORT SELECTED', info.detail, 'Port ini sudah dipilih. Saat instalasi dimulai, website akan memakai port yang sama.');
      }
      updateActionArea();
    } catch (error) {
      console.error('Gagal membaca daftar port USB:', error);
      updatePortUi('UNSUPPORTED', 'Browser tidak dapat membaca daftar perangkat serial.', 'Pastikan menggunakan Chrome atau Edge versi terbaru dan buka website melalui HTTPS.');
    }
  }

  async function choosePort() {
    if (!secure) {
      updatePortUi('HTTPS REQUIRED', 'Akses USB diblokir pada halaman HTTP biasa.', 'Buka website melalui HTTPS atau localhost.');
      return;
    }
    if (!serialSupported) {
      updatePortUi('UNSUPPORTED', 'Browser ini belum mendukung Web Serial.', 'Gunakan Chrome atau Edge versi terbaru pada Windows, macOS, atau Linux desktop.');
      return;
    }
    choosePortButton.disabled = true;
    try {
      // The browser's native chooser is required: websites cannot enumerate every OS serial port silently.
      const port = await navigator.serial.requestPort();
      selectedPort = port;
      selectedByChooser = true;
      await refreshAuthorizedPorts();
      const index = authorizedPorts.indexOf(port);
      const detail = describePort(port, Math.max(0, index));
      updatePortUi('CONNECTED', detail.detail, 'Perangkat sudah dipilih dari dialog browser. Pertahankan kabel USB tetap terhubung selama proses flash.');
      updateActionArea();
    } catch (error) {
      if (error && error.name === 'NotFoundError') {
        updatePortUi('NOT SELECTED', 'Pemilihan port dibatalkan. Tidak ada perangkat yang dipilih.', 'Sambungkan board dengan kabel USB-C data, lalu klik “Pilih port USB” lagi.');
      } else {
        console.error('Pemilihan port USB gagal:', error);
        updatePortUi('DISCONNECTED', error?.message || 'Tidak dapat memilih port USB.', 'Coba cabut-pasang kabel USB dan pilih port kembali.');
      }
    } finally {
      choosePortButton.disabled = false;
    }
  }

  async function startInstall() {
    if (!selectedPort || !firmwareReady || !firmwareManifestUrl || installInProgress) return;
    installInProgress = true;
    const activePort = selectedPort;
    choosePortButton.disabled = true;
    refreshPortsButton.disabled = true;
    portSelect.disabled = true;
    updateActionArea();
    installButton.textContent = 'Membuka installer…';
    let portOpened = false;
    try {
      // ESP Web Tools' dialog accepts an existing SerialPort, so the user chooses the port only once.
      // Gunakan browser bundle resmi ESP Web Tools. File dist/install-dialog.js
      // adalah hasil TypeScript mentah yang masih memiliki bare import "tslib".
      // Bundle dist/web/install-button.js sudah menggabungkan dependensinya dan
      // mendaftarkan ewt-install-dialog melalui connect -> install-dialog.
      const moduleLoad = import('https://unpkg.com/esp-web-tools@10.5.3/dist/web/install-button.js?module');
      let moduleTimer;
      try {
        await Promise.race([
          moduleLoad,
          new Promise((_, reject) => {
            moduleTimer = setTimeout(() => reject(new Error('Modul installer tidak selesai dimuat dalam 20 detik. Muat ulang halaman dengan Ctrl+F5 lalu coba lagi.')), 20000);
          })
        ]);
      } finally {
        clearTimeout(moduleTimer);
      }
      if (!customElements.get('ewt-install-dialog')) {
        throw new Error('Komponen dialog installer tidak berhasil didaftarkan. Muat ulang halaman dengan Ctrl+F5 lalu coba lagi.');
      }
      await activePort.open({ baudRate: 115200, bufferSize: 8192 });
      portOpened = true;
      const dialog = document.createElement('ewt-install-dialog');
      dialog.port = activePort;
      dialog.manifestPath = firmwareManifestUrl;
      dialog.addEventListener('closed', async () => {
        try { if (portOpened) await activePort.close(); } catch (closeError) { console.warn('Port close:', closeError); }
        portOpened = false;
        installInProgress = false;
        choosePortButton.disabled = false;
        refreshPortsButton.disabled = false;
        portSelect.disabled = false;
        installButton.innerHTML = 'Install firmware <span>↗</span>';
        updateActionArea();
        await refreshAuthorizedPorts();
      }, { once: true });
      document.body.appendChild(dialog);
    } catch (error) {
      console.error('Installer error:', error);
      if (portOpened) {
        try { await activePort.close(); } catch (_) {}
      }
      installInProgress = false;
      choosePortButton.disabled = false;
      refreshPortsButton.disabled = false;
      portSelect.disabled = false;
      installButton.innerHTML = 'Install firmware <span>↗</span>';
      updatePortUi('DISCONNECTED', error?.message || 'Koneksi ke board gagal.', 'Pastikan port yang dipilih benar, kabel USB mendukung data, dan tutup Serial Monitor sebelum mencoba lagi.');
      updateActionArea();
    }
  }

  portSelect.addEventListener('change', () => {
    const index = Number(portSelect.value);
    if (portSelect.value === '' || !Number.isInteger(index) || !authorizedPorts[index]) {
      selectedPort = null;
      selectedByChooser = false;
      updatePortUi('NOT SELECTED', 'Belum ada port USB yang dipilih.', 'Klik “Pilih port USB” untuk membuka daftar perangkat yang tersambung.');
    } else {
      selectedPort = authorizedPorts[index];
      selectedByChooser = false;
      updatePortUi('PORT SELECTED', describePort(selectedPort, index).detail, 'Port dipilih dari daftar perangkat yang pernah diizinkan browser. Koneksi akan diverifikasi saat instalasi.');
    }
    updateActionArea();
  });

  choosePortButton.addEventListener('click', choosePort);
  refreshPortsButton.addEventListener('click', refreshAuthorizedPorts);
  installButton.addEventListener('click', startInstall);
  networkForm.addEventListener('submit', saveNetworkConfig);

  if (serialSupported) {
    navigator.serial.addEventListener('connect', async (event) => {
      await refreshAuthorizedPorts();
      if (selectedPort === event.port) {
        selectedByChooser = true;
        updatePortUi('CONNECTED', describePort(event.port, Math.max(0, authorizedPorts.indexOf(event.port))).detail, 'Perangkat USB terdeteksi dan port sudah dipilih.');
      } else {
        updatePortUi('USB DETECTED', 'Perangkat serial USB baru terdeteksi. Pilih port untuk menggunakannya.', 'Klik “Pilih port USB”, lalu pilih perangkat XIAO ESP32-S3 dari dialog browser.');
      }
    });
    navigator.serial.addEventListener('disconnect', async (event) => {
      const wasSelected = selectedPort === event.port;
      if (wasSelected) {
        selectedPort = null;
        selectedByChooser = false;
      }
      await refreshAuthorizedPorts();
      if (wasSelected) {
        portSelect.value = '';
        updatePortUi('DISCONNECTED', 'Perangkat USB terputus. Sambungkan kembali kabel USB.', 'Setelah kabel tersambung kembali, klik “Pilih port USB” dan pilih board lagi.');
        updateActionArea();
      }
    });
  }

  async function checkFirmware() {
    if (!secure) {
      setFirmwareStatus('bad', 'Halaman membutuhkan HTTPS atau localhost');
      updateActionArea();
      return;
    }
    if (!serialSupported) {
      setFirmwareStatus('bad', 'Browser tidak mendukung Web Serial');
      updateActionArea();
      return;
    }
    try {
      const manifestUrl = new URL('./manifest.json', location.href);
      const response = await fetch(manifestUrl, { cache: 'no-store' });
      if (!response.ok) throw new Error('manifest tidak ditemukan');
      const manifest = await response.json();
      const build = (manifest.builds || []).find(item => item.chipFamily === 'ESP32-S3');
      if (!build || !Array.isArray(build.parts) || !build.parts.length) throw new Error('build ESP32-S3 belum disiapkan');
      const partUrl = new URL(build.parts[0].path, manifestUrl);
      const binaryResponse = await fetch(partUrl, { method: 'HEAD', cache: 'no-store' });
      if (!binaryResponse.ok) throw new Error('factory binary belum diunggah');
      firmwareReady = true;
      firmwareManifestUrl = manifestUrl.href;
      setFirmwareStatus('ready', `Firmware ${manifest.version || ''} tersedia untuk install`);
    } catch (error) {
      firmwareReady = false;
      firmwareManifestUrl = null;
      setFirmwareStatus('pending', 'Menunggu firmware factory');
    }
    updateActionArea();
  }

  (async () => {
    if (!secure) {
      updatePortUi('HTTPS REQUIRED', 'Akses USB membutuhkan halaman HTTPS atau localhost.', 'Buka website melalui HTTPS agar pemilihan port USB diizinkan browser.');
    } else if (!serialSupported) {
      updatePortUi('UNSUPPORTED', 'Web Serial tidak tersedia pada browser ini.', 'Gunakan Google Chrome atau Microsoft Edge terbaru di laptop/desktop.');
      choosePortButton.disabled = true;
      portSelect.disabled = true;
    } else {
      await refreshAuthorizedPorts();
      await checkFirmware();
    }
    updateActionArea();
  })();
})();
