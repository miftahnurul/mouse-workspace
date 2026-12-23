(() => {
  const root = document.getElementById('mouse');
  const get = (selector) => root.querySelector(selector);
  const storageKey = 'workspace-ai:demo:v1';
  const themeKey = 'workspace-ai:theme';
  const exampleResponses = {
    'Demo A': 'Buka dengan hasil yang dicari pembaca.\n\n“Bandingkan jawaban dari beberapa model AI dalam satu ruang kerja.”\n\nLanjutkan dengan contoh tugas, seperti meminta dua model meninjau draf yang sama.',
    'Demo B': 'Mulai dengan masalah yang sudah akrab.\n\n“Masih menyalin prompt yang sama ke beberapa tab?”\n\nTunjukkan alurnya dalam satu kalimat. Kirim sekali, bandingkan jawaban, lalu simpan respons pilihan.',
    'Demo C': 'Pakai ajakan yang menyebut tindakan pertama.\n\n“Hubungkan dua profil AI, lalu coba kirim satu prompt ke keduanya.”\n\nTempatkan detail teknis setelah contoh penggunaan.'
  };
  const profileDialog = get('[data-profile-dialog]');
  const exportDialog = get('[data-export-dialog]');
  const profileForm = get('.aw-profile-form');
  const prompt = get('#aw-prompt');
  const status = get('[data-status]');
  const targets = get('[data-targets]');
  const resultList = get('[data-results]');
  const exportOptions = get('[data-export-options]');
  const download = get('[data-download]');
  const themePicker = get('#aw-theme');
  const themeNotice = get('[data-theme-notice]');
  function showStorageError(message) {
    const error = get('[data-storage-error]');
    error.hidden = false;
    error.textContent = message;
  }

  function element(tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = value;
    return node;
  }

  function checkbox(label, checked, changed) {
    const option = element('label', 'aw-choice');
    const input = element('input');
    input.type = 'checkbox';
    input.checked = checked;
    input.addEventListener('change', () => changed(input.checked));
    option.append(input, element('span', '', label));
    return option;
  }

  const online = location.origin === 'http://127.0.0.1:8765';
  get('[data-exit]').hidden = !online;
  get('[data-exit]').onclick = async () => {
    if (spaces.some(busy)) return alert('Tunggu sampai semua jawaban diterima.');
    if (!confirm('Hentikan layanan Mouse Workspace di perangkat ini?')) return;
    try {
      await request('exit', {});
      root.replaceChildren(element('p', 'tools', 'Aplikasi ditutup. Jalankan Mouse Workspace.exe untuk membuka kembali.'));
    } catch (error) {
      showStorageError(error.message);
    }
  };
  const guide = get('[data-guide]');
  const providerField = get('#aw-provider');
  const keyField = get('#api-key');
  const connection = get('[data-connection]');
  const isMuse = profile => profile.provider === 'Muse AI';
  const busy = item => item.results.some(r => r.pending);
  const successful = result => !result.failed && !result.pending && !result.manual;
  const responseText = result => result.text ?? exampleResponses[result.profile.provider];
  const label = profile => profile.model ? profile.provider + ' · ' + profile.model : profile.provider;

  async function request(route, data) {
    if (!online) throw Error('Buka Mouse Workspace.cmd untuk menggunakan API.');
    let response;
    try {
      response = await fetch('/api/' + route, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
      });
    } catch {
      throw Error('Layanan lokal terputus. Jalankan Mouse Workspace.cmd dan periksa status sebelum mencoba ulang.');
    }
    const body = await response.json();
    if (!response.ok) throw Error(body.error || 'Layanan menolak permintaan.');
    return body;
  }

  function updateRecipients() {
    const selection = profiles.filter(p => p.selected);
    get('[data-count]').textContent = selection.length + ' / 3 dipilih';
    get('[data-muse-note]').hidden = !selection.some(isMuse);
    get('[data-send]').disabled = !selection.length || selection.length > 3 || !prompt.value.trim() || busy(current);

    targets.querySelectorAll('input').forEach(input => {
      input.disabled = !input.checked && selection.length >= 3;
    });
  }

  function quotaLabel(profile) {
    const time = profile.checkedAt ? ' · ' + new Date(profile.checkedAt).toLocaleString('id-ID') : '';
    return 'Sisa kuota ' + (profile.remaining ?? 'tidak tersedia') + time;
  }

  function recordQuota(profile, reply) {
    profile.remaining = reply.remaining ?? null;
    profile.checkedAt = Date.now();
  }

  function profileButton(text, handler) {
    const button = element('button', '', text);
    button.type = 'button';
    button.onclick = async () => {
      button.disabled = true;
      try {
        await handler();
      } catch (error) {
        connection.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    };
    return button;
  }

  async function removeProfile(profile) {
    const warning = isMuse(profile)
      ? 'Keluar dari Muse di jendela profil ini terlebih dahulu. Menghapus pintasan tidak mengakhiri sesi browser. Hapus pintasan ' + profile.name + '?'
      : 'Hapus profil ' + profile.name + ' beserta kunci lokalnya? Riwayat respons tetap disimpan.';
    if (!confirm(warning)) return;
    if (profile.id && !isMuse(profile)) await request('delete', { id: profile.id, provider: profile.provider });
    profiles.splice(profiles.indexOf(profile), 1);
    for (const item of spaces) item.selected = item.selected.filter(name => name !== profile.name);
    saveWorkspace();
    renderProfiles();
    connection.textContent = 'Profil dihapus.';
  }

  function renderProfiles() {
    get('.demo').textContent = profiles.some(isMuse) ? 'Muse · Sesi browser' : profiles.some(p => p.id) ? 'Koneksi API' : 'Mode simulasi';
    get('[data-profile-total]').textContent = '(' + profiles.length + ')';
    get('[data-profiles]').replaceChildren(...profiles.map(profile => {
      const row = element('li', 'aw-profile');
      const details = element('div', 'aw-profile-details');
      details.append(element('h3', '', profile.name), element('p', '', profile.provider));
      if (isMuse(profile)) {
        details.append(profileButton('Buka Muse', async () => {
          await request('muse', { id: profile.id });
          connection.textContent = 'Periksa akun aktif di jendela Muse.';
        }));
        details.append(profileButton('Cek kuota', async () => {
          connection.textContent = 'Memeriksa kuota ' + profile.name + '…';
          const reply = await request('muse/quota', { id: profile.id });
          recordQuota(profile, reply);
          saveWorkspace();
          renderProfiles();
          connection.textContent = reply.remaining == null
            ? 'Kuota belum terbaca. Buka panel penggunaan di Muse, lalu cek kembali.'
            : 'Kuota ' + profile.name + ' diperbarui.';
        }));
      } else if (profile.id) {
        const models = element('select');
        models.setAttribute('aria-label', 'Model untuk ' + profile.name);
        models.replaceChildren(...profile.models.map(model => new Option(model, model)));
        models.value = profile.model;
        models.onchange = () => {
          profile.model = models.value;
          saveWorkspace();
        };
        const check = profileButton('Periksa', async () => {
          const info = await request('check', { provider: profile.provider, id: profile.id });
          profile.models = info.models;
          if (!info.models.includes(profile.model)) profile.model = defaultModel(info.models);
          saveWorkspace();
          renderProfiles();
          connection.textContent = profile.name + ' berhasil diverifikasi.';
        });
        details.append(models, check);
      }
      const usage = profile.tokens == null ? 'Kuota tidak tersedia' :
        profile.tokens + ' token pada permintaan terakhir · ' + new Date(profile.measured).toLocaleString('id-ID') + ' · Sisa kuota tidak tersedia';
      details.append(element('small', 'aw-secondary', isMuse(profile) ? quotaLabel(profile) : usage));
      const remove = profileButton(isMuse(profile) ? 'Lepas' : 'Hapus', () => removeProfile(profile));
      remove.disabled = spaces.some(s => s.results.some(r => r.pending && r.profile.name === profile.name));
      details.append(remove);
      row.append(details);
      return row;
    }));
    targets.replaceChildren(...profiles.map(profile => checkbox(profile.name + ' · ' + label(profile) +
      (isMuse(profile) ? ' · ' + quotaLabel(profile) : ''), profile.selected, checked => {
      profile.selected = checked;
      updateRecipients();
      saveWorkspace();
    })));
    updateRecipients();
  }

  function renderResults() {
    get('[data-action=export]').disabled = !results.some(successful);
    const sent = get('[data-sent]');
    sent.hidden = !results.length;
    sent.textContent = 'Prompt · ' + sentPrompt;
    if (!results.length) {
      resultList.replaceChildren(element('p', 'aw-secondary', 'Kirim prompt untuk melihat respons tiap profil.'));
      return;
    }
    resultList.replaceChildren(...results.map(result => {
      const panel = element('article', 'aw-result');
      const header = element('div', 'aw-row aw-between aw-result-header');
      const identity = element('div');
      identity.append(element('h3', '', result.profile.name), element('div', 'aw-secondary', label(result.profile)));
      const state = result.manual ? 'Draf lama' : result.pending ? 'Menunggu…' : result.failed ? 'Gagal' : 'Berhasil';
      header.append(identity, element('span', result.pending || result.manual ? 'aw-secondary' : result.failed ? 'aw-error' : 'aw-ok', state));
      panel.append(header);
      if (isMuse(result.profile)) {
        const account = profiles.find(p => p.id === result.profile.id);
        if (account) panel.append(element('small', 'aw-secondary', quotaLabel(account)));
      }
      if (result.manual) {
        panel.append(element('p', 'aw-result-content', result.draft || 'Prompt lama belum memiliki jawaban.'));
      } else if (result.failed) {
        panel.append(element('p', 'aw-result-content', result.error || 'Pengiriman demo gagal.'));
        const active = profiles.find(p => p.name === result.profile.name && p.id === result.profile.id && p.provider === result.profile.provider);
        if (active) {
          const retry = element('button', '', 'Coba ulang');
          retry.onclick = () => deliver(current, result);
          panel.append(retry);
        }
      } else if (!result.pending) {
        panel.append(element('p', 'aw-result-content', responseText(result)));
        if (result.tokens != null) panel.append(element('small', 'aw-secondary', result.tokens + ' token digunakan'));
      }
      return panel;
    }));
    status.textContent = busy(current) ? 'Permintaan sedang diproses.' : '';
  }

  function refresh(item) {
    saveWorkspace();
    if (page === 'editor' && current === item) {
      renderResults();
      updateRecipients();
    } else if (page === 'profiles') renderProfiles();
    else if (page === 'list') renderList();
  }

  async function deliver(item, result) {
    const profile = result.profile;
    result.pending = true;
    result.failed = false;
    result.included = false;
    refresh(item);
    try {
      if (isMuse(profile)) {
        const reply = await request('muse/chat', { id: profile.id, prompt: item.sentPrompt });
        result.text = reply.text;
        const active = profiles.find(p => p.id === profile.id);
        if (active) recordQuota(active, reply);
      } else if (profile.id) {
        const messages = [];
        for (const turn of item.previous || []) {
          const prior = turn.results.find(r => r.profile.id === profile.id && successful(r));
          if (prior) messages.push({ role: 'user', content: turn.prompt }, { role: 'assistant', content: prior.text });
        }
        messages.push({ role: 'user', content: item.sentPrompt });
        const reply = await request('chat', { ...profile, messages });
        result.text = reply.text;
        result.tokens = reply.tokens;
        const active = profiles.find(p => p.id === profile.id);
        if (active) {
          active.tokens = reply.tokens;
          active.measured = Date.now();
        }
      } else {
        result.text = exampleResponses[profile.provider];
      }
      result.included = true;
      delete result.error;
    } catch (error) {
      result.failed = true;
      result.error = error.message;
    } finally {
      result.pending = false;
      item.updated = Date.now();
      refresh(item);
      if (isMuse(profile) && current === item && page === 'editor') renderProfiles();
    }
  }

  function defaultModel(models) {
    return models.find(id => /^(gpt-4\.1-mini|gemini-2\.5-flash)$/.test(id)) ||
      models.find(id => /^(gpt-|gemini-)/.test(id) && !/image|audio|embedding|realtime/.test(id)) || models[0];
  }

  function configureProvider() {
    const demo = providerField.value.startsWith('Demo');
    const muse = providerField.value === 'Muse AI';
    keyField.hidden = get('label[for=api-key]').hidden = demo || muse;
    keyField.required = !keyField.hidden;
    keyField.disabled = keyField.hidden;
    profileForm.querySelector('[type=submit]').textContent = muse ? 'Masuk ke Muse' : 'Hubungkan profil';
    keyField.value = '';
    guide.textContent = muse ? 'Masuk lewat muse.ai. Setiap profil memiliki sesi browser sendiri di perangkat ini.' :
      demo ? 'Respons contoh untuk simulasi.' : 'Kunci disimpan di Windows Credential Manager. Pilih model di Profil AI setelah koneksi berhasil.';
  }
  providerField.onchange = configureProvider;
  profileDialog.onclose = () => { keyField.value = ''; };
  profileDialog.oncancel = event => {
    if (profileForm.querySelector('[type=submit]').disabled) event.preventDefault();
  };
  profileForm.onsubmit = async event => {
    event.preventDefault();
    const name = get('#aw-name').value.trim();
    const provider = providerField.value;
    const error = get('[data-profile-error]');
    const submit = profileForm.querySelector('[type=submit]');
    if (submit.disabled) return;
    error.hidden = true;
    try {
      if (!name || profiles.some(p => p.name.toLowerCase() === name.toLowerCase())) throw Error('Isi nama profil yang unik.');
      submit.disabled = true;
      profileForm.querySelector('[data-action=cancel-profile]').disabled = true;
      submit.textContent = 'Memeriksa…';
      const profile = { name, provider, selected: profiles.filter(p => p.selected).length < 3 };
      if (isMuse(profile)) {
        const session = await request('muse', {});
        profile.id = session.id;
      } else if (!provider.startsWith('Demo')) {
        const info = await request('connect', { provider, key: keyField.value.trim() });
        Object.assign(profile, info, { model: defaultModel(info.models) });
      }
      profiles.push(profile);
      renderProfiles();
      saveWorkspace();
      profileDialog.close();
      connection.textContent = isMuse(profile) ? 'Selesaikan login ' + name + ' di jendela Muse.' : name + ' ditambahkan.';
    } catch (problem) {
      error.textContent = problem.message;
      error.hidden = false;
    } finally {
      submit.disabled = false;
      profileForm.querySelector('[data-action=cancel-profile]').disabled = false;
      submit.textContent = provider === 'Muse AI' ? 'Masuk ke Muse' : 'Hubungkan profil';
    }
  };

  prompt.oninput = () => {
    updateRecipients();
    saveWorkspace();
  };
  get('.aw-compose').onsubmit = event => {
    event.preventDefault();
    if (get('[data-send]').disabled) return;
    if (results.some(r => r.manual) && !confirm('Masih ada jawaban Muse yang belum disimpan. Lanjutkan ke prompt baru?')) return;
    if (results.length) {
      current.previous ??= [];
      current.previous.push({ prompt: sentPrompt, results });
    }
    current.sentAt = Date.now();
    sentPrompt = prompt.value.trim();
    results = profiles.filter(p => p.selected).map(({ name, provider, model, id }) => {
      const profile = { name, provider, model, id };
      return { profile, pending: true };
    });
    prompt.value = '';
    refresh(current);
    for (const result of results) deliver(current, result);
  };
  get('[data-action=add]').onclick = () => {
    profileForm.reset();
    providerField.value = 'Muse AI';
    configureProvider();
    get('[data-profile-error]').hidden = true;
    profileDialog.showModal();
    get('#aw-name').focus();
  };

  function updatePreview() {
    const selected = results.filter((result) => successful(result) && result.included);
    const sections = selected.map((result) => `## ${result.profile.name}\n\n${responseText(result)}`);
    const markdown = selected.length ? ['# ' + current.name, '## Prompt', sentPrompt, ...sections].join('\n\n') + '\n' : '';
    download.download = current.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '.md';
    get('#aw-preview').value = markdown;
    get('[data-action=copy]').disabled = !markdown;
    get('[data-copy-status]').textContent = '';
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = markdown ? URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' })) : undefined;
    if (previewUrl) download.href = previewUrl;
    else download.removeAttribute('href');
    download.setAttribute('aria-disabled', String(!previewUrl));
  }

  get('[data-action=cancel-profile]').addEventListener('click', () => profileDialog.close());
  get('[data-action=export]').addEventListener('click', () => {
    exportOptions.replaceChildren(...results.filter(successful).map((result) =>
      checkbox(result.profile.name, result.included, (checked) => {
        result.included = checked;
        updatePreview();
        saveWorkspace();
      })));
    updatePreview();
    exportDialog.showModal();
  });
  get('[data-action=copy]').addEventListener('click', async () => {
    const preview = get('#aw-preview');
    const feedback = get('[data-copy-status]');
    try {
      await navigator.clipboard.writeText(preview.value);
      feedback.textContent = 'Markdown disalin.';
    } catch {
      preview.focus();
      preview.select();
      feedback.textContent = 'Tekan Ctrl+C untuk menyalin Markdown yang dipilih.';
    }
  });
  get('[data-action=cancel-export]').addEventListener('click', () => exportDialog.close());
  exportDialog.addEventListener('close', () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = undefined;
  });

  try {
    const savedTheme = localStorage.getItem(themeKey);
    if (Array.from(themePicker.options).some((option) => option.value === savedTheme)) {
      themePicker.value = savedTheme;
      document.documentElement.dataset.theme = savedTheme;
    }
  } catch {
    themeNotice.textContent = 'Preferensi tema sebelumnya tidak bisa dibaca.';
    themeNotice.hidden = false;
  }

  themePicker.addEventListener('change', () => {
    document.documentElement.dataset.theme = themePicker.value;
    try {
      localStorage.setItem(themeKey, themePicker.value);
      themeNotice.hidden = true;
    } catch {
      themeNotice.textContent = 'Tema aktif, tetapi pilihannya tidak bisa disimpan.';
      themeNotice.hidden = false;
    }
  });


  const icons = {
    grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    users: 'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0 M16 4a3.5 3.5 0 0 1 0 7 M17 14q5 1 5 7',
    clock: 'M4 5v5h5 M4 10a9 9 0 1 1 1 7 M12 7v5l3 2',
    sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
    monitor: 'M3 4h18v13H3z M12 17v4M8 21h8',
    plus: 'M5 12h14M12 5v14',
    search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
    down: 'M12 3v18m-6-6 6 6 6-6',
    back: 'M21 12H3l6-6m-6 6 6 6',
    send: 'M3 3l18 9-18 9 3-9z M6 12h15',
    download: 'M12 3v12l-5-5m5 5 5-5M4 15v5h16v-5',
    star: 'M12 2l3 6.4 7 1-5 5 1.2 7L12 18l-6.2 3.4L7 14.4l-5-5 7-1z',
    pen: 'M4 16 17 3l4 4L8 20l-5 1z M14 6l4 4',
    file: 'M5 2h9l5 5v15H5z M14 2v6h5 M9 12h6m-6 4h4',
    code: 'M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
    book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
    chart: 'M4 4v16h17M9 15v-4m5 4V5m5 10V8',
    folder: 'M2 6q0-2 2-2h5l3 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2z M2 10h20'
  };

  function icon(name) {
    const node = element('i');
    node.setAttribute('aria-hidden', 'true');
    node.innerHTML = '<svg viewBox="0 0 24 24"><path d="' + icons[name] + '"/></svg>';
    return node;
  }
  root.querySelectorAll('[data-icon]').forEach(node => node.replaceWith(icon(node.dataset.icon)));

  const initialProfiles = [
    { name: 'Penulis utama', provider: 'Demo A', selected: true },
    { name: 'Peninjau', provider: 'Demo B', selected: true }
  ];
  function workspace(name, symbol, draft, profiles) {
    return { name, symbol, draft, selected: profiles.slice(0, 3).map(p => p.name), sentPrompt: '', results: [], updated: Date.now() };
  }

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (saved?.spaces?.length && Array.isArray(saved.profiles)) return saved;
      if (Array.isArray(saved?.profiles) && Array.isArray(saved.results)) {
        const original = workspace('Tinjau draf peluncuran', 'file', saved.draft, saved.profiles.filter(p => p.selected));
        original.results = saved.results;
        original.sentPrompt = saved.sentPrompt;
        return { profiles: saved.profiles, spaces: [original] };
      }
    } catch {
      showStorageError('Data lokal tidak dapat dibaca.');
    }
    const examples = [
      ['Tinjau draf peluncuran', 'file', prompt.value],
      ['Riset pengguna', 'chart', 'Susun pertanyaan untuk wawancara pengguna baru.'],
      ['Panduan gaya bahasa', 'book', 'Tinjau konsistensi gaya bahasa dalam dokumentasi produk.'],
      ['Review kode', 'code', 'Jelaskan cara menguji pengiriman paralel ke beberapa profil.'],
      ['Ide konten mingguan', 'folder', 'Buat rencana konten untuk lima hari kerja.']
    ];
    const spaces = examples.map(([name, symbol, draft], index) => {
      const item = workspace(name, symbol, draft, index % 2 ? [initialProfiles[0]] : initialProfiles);
      item.starred = index < 2;
      item.updated -= index * 86400000;
      return item;
    });
    return { spaces, profiles: initialProfiles };
  }

  const { spaces, profiles } = load();
  for (const item of spaces) {
    for (const result of item.results) {
      if (result.pending) {
        result.pending = false;
        result.failed = true;
        result.error = 'Permintaan terputus. Periksa penggunaan sebelum mengirim ulang.';
      }
    }
  }
  let current = spaces[0];
  let page = 'list';
  let results = [];
  let sentPrompt = '';
  let previewUrl;
  let favoritesOnly = false;
  let newestFirst = true;
  const profileFilter = get('#profile-filter');
  const search = get('input[type=search]');
  const dateFormat = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });

  function saveWorkspace() {
    if (page === 'editor') {
      current.draft = prompt.value;
      current.selected = profiles.filter(p => p.selected).map(p => p.name);
      current.sentPrompt = sentPrompt;
      current.results = results;
      current.updated = Date.now();
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify({ spaces, profiles }));
      get('[data-storage-error]').hidden = true;
    } catch {
      showStorageError('Penyimpanan lokal gagal. Perubahan bisa hilang saat halaman ditutup.');
    }
  }

  function linkTo(item) {
    const button = element('button', 'space-link');
    const badge = element('span', 'symbol ' + item.symbol);
    badge.append(icon(item.symbol));
    button.append(badge, element('span', '', item.name));
    button.onclick = () => show('editor', item);
    return button;
  }

  function renderPins() {
    const pins = spaces.filter(item => item.starred);
    get('.pinned').hidden = !pins.length;
    get('[data-pins]').replaceChildren(...pins.map(linkTo));
  }

  function action(label, symbol, handle) {
    const button = element('button', 'icon-button');
    button.setAttribute('aria-label', label);
    button.title = label;
    button.append(icon(symbol));
    button.onclick = handle;
    return button;
  }

  function renderList() {
    const term = search.value.trim().toLowerCase();
    const visible = spaces.filter(item =>
      (!favoritesOnly || item.starred) && item.name.toLowerCase().includes(term) &&
      (!profileFilter.value || item.selected.includes(profileFilter.value))
    ).sort((a, b) => newestFirst ? b.updated - a.updated : a.updated - b.updated);
    get('tbody').replaceChildren(...visible.map(item => {
      const row = element('tr');
      const title = element('td');
      title.append(linkTo(item));
      const people = element('td', 'people');
      for (const name of item.selected) {
        const profile = profiles.find(p => p.name === name);
        const avatar = element('span', 'avatar', profile.id ? profile.name[0] : profile.provider.slice(-1));
        avatar.title = name + ' · ' + profile.provider;
        avatar.setAttribute('aria-label', avatar.title);
        people.append(avatar);
      }
      if (!item.selected.length) people.textContent = '—';
      const failed = item.results.some(r => r.failed);
      const state = element('td', 'state');
      state.append(element('span', failed ? 'failed' : item.results.length ? 'done' : 'draft',
        busy(item) ? 'Memproses' : failed ? 'Perlu dicoba ulang' : item.results.some(r => r.manual) ? 'Menunggu Muse' : item.results.length ? 'Ada respons' : 'Draf'));
      const actions = element('td', 'actions');
      const star = action('Favorit · ' + item.name, 'star', () => {
        item.starred = !item.starred;
        saveWorkspace();
        renderPins();
        renderList();
      });
      star.setAttribute('aria-pressed', String(Boolean(item.starred)));
      actions.append(star, action('Ubah nama · ' + item.name, 'pen', () => editName(item)));
      row.append(title, people, state, element('td', 'date', dateFormat.format(item.updated)), actions);
      return row;
    }));
    get('.summary').textContent = visible.length ? visible.length + ' dari ' + spaces.length + ' workspace' : 'Tidak ada workspace yang cocok.';
  }

  function show(next, item = current) {
    current = item;
    page = next;
    const titles = { list: 'Workspace', profiles: 'Profil AI', history: 'Riwayat', editor: item.name };
    for (const key of Object.keys(titles)) get('#' + key).hidden = key !== page;
    get('h1').textContent = titles[page];
    document.title = titles[page] + ' · Mouse Workspace';
    root.querySelectorAll('nav button').forEach(button => {
      button.classList.toggle('active', button.dataset.page === (page === 'editor' ? 'list' : page));
    });
    const add = get('[data-action=add]');
    add.hidden = !['profiles', 'editor'].includes(page);
    get('[data-new]').hidden = page === 'profiles';
    if (page === 'profiles') get('.top').append(add);
    if (page === 'editor') {
      get('#editor .back').after(add);
      prompt.value = item.draft;
      profiles.forEach(profile => { profile.selected = item.selected.includes(profile.name); });
      sentPrompt = item.sentPrompt;
      results = item.results;
      status.textContent = '';
      renderResults();
    }
    if (page === 'history') {
      const recent = spaces.filter(s => s.results.length).sort((a, b) => (b.sentAt || 0) - (a.sentAt || 0));
      get('[data-log]').replaceChildren(...recent.map(s => {
        const entry = element('div', 'log-entry');
        entry.append(linkTo(s));
        for (const turn of [...(s.previous || []), { prompt: s.sentPrompt, results: s.results }].reverse()) {
          const detail = element('details');
          detail.append(element('summary', '', turn.prompt));
          for (const answer of turn.results) {
            detail.append(element('strong', '', answer.profile.name),
              element('p', 'aw-result-content', successful(answer) ? responseText(answer) : answer.error || 'Belum ada respons.'));
          }
          entry.append(detail);
        }
        const clear = profileButton('Hapus percakapan', () => {
          if (!confirm('Hapus seluruh percakapan di ' + s.name + '?')) return;
          s.previous = [];
          s.results = [];
          s.sentPrompt = '';
          saveWorkspace();
          show('history');
        });
        clear.disabled = busy(s);
        entry.append(clear);
        return entry;
      }));
      if (!recent.length) get('[data-log]').textContent = 'Belum ada percakapan.';
    }
    if (page === 'list') {
      const last = profileFilter.value;
      profileFilter.replaceChildren(new Option('Semua profil', ''), ...profiles.map(p => new Option(p.name, p.name)));
      profileFilter.value = last;
      renderList();
    }
    renderProfiles();
    renderPins();
  }

  const dialog = get('#workspace-dialog');
  const nameField = get('#workspace-name');
  let renaming;
  function editName(item) {
    renaming = item;
    nameField.value = item?.name ?? '';
    nameField.setCustomValidity('');
    get('#workspace-form h2').textContent = item ? 'Ubah nama workspace' : 'Workspace baru';
    get('#workspace-form .aw-primary').textContent = item ? 'Simpan' : 'Buat workspace';
    dialog.showModal();
    nameField.focus();
  }
  nameField.oninput = () => nameField.setCustomValidity('');
  get('#workspace-form').onsubmit = event => {
    event.preventDefault();
    const name = nameField.value.trim();
    if (!name || spaces.some(s => s !== renaming && s.name.toLowerCase() === name.toLowerCase())) {
      nameField.setCustomValidity(name ? 'Nama workspace sudah dipakai.' : 'Isi nama workspace.');
      nameField.reportValidity();
      return;
    }
    dialog.close();
    if (renaming) {
      renaming.name = name;
      renaming.updated = Date.now();
      renderList();
      renderPins();
    } else {
      const real = profiles.some(isMuse) ? profiles.filter(isMuse) : profiles.filter(p => p.id);
      const created = workspace(name, 'folder', '', real.length ? real.slice(0, 1) : profiles);
      spaces.unshift(created);
      show('editor', created);
      prompt.focus();
    }
    saveWorkspace();
  };
  get('[data-cancel]').onclick = () => dialog.close();
  get('[data-new]').onclick = () => editName(null);
  root.querySelectorAll('[data-page]').forEach(button => button.onclick = () => show(button.dataset.page));
  root.querySelectorAll('[data-filter]').forEach(button => button.onclick = () => {
    favoritesOnly = button.dataset.filter === 'starred';
    root.querySelectorAll('[data-filter]').forEach(tab => tab.setAttribute('aria-pressed', String(tab === button)));
    renderList();
  });
  get('[data-sort]').onclick = () => {
    newestFirst = !newestFirst;
    get('[data-sort]').classList.toggle('ascending', !newestFirst);
    renderList();
  };
  search.oninput = profileFilter.onchange = renderList;
  connection.textContent = online
    ? 'Pilih Tambah profil untuk masuk ke Muse. Buka Muse kembali untuk melanjutkan sesi akun tersebut.'
    : 'Untuk membuka sesi Muse, jalankan Mouse Workspace.cmd dari folder aplikasi.';
  show('list');
})();


