document.addEventListener('DOMContentLoaded', () => {
    // --- STATE MANAGEMENT ---
    const DEFAULT_PLAYERS = ['Iman', 'Sanaz', 'Reza', 'Hanieh', 'Sahar', 'Hosein', 'Saeid', 'Roya', 'Mahsa'];
    const OLD_DEFAULT_PLAYERS = ['میلاد', 'فاطمه', 'امیرحسین', 'فهیمه', 'محمد', 'مسعود', 'یاسمن', 'نیلا', 'زهرا', 'سمن', 'هانیه', 'حلما', 'نسرین', 'فرشته', 'عباس'];
    // Capitalize the first letter of Latin names (iman -> Iman); Persian names are untouched
    const normalizeName = (n) => (n || '').trim().replace(/\s+/g, ' ').replace(/^[a-z]/, c => c.toUpperCase());
    let state = {
        modalStack: [], // For nested modals
        history: [], // Simple view stack
        games: [],
        activeGameId: null,
        recentPlayers: [...DEFAULT_PLAYERS],
    };

    moment.locale('fa');

    const STORAGE_KEY = window.SHELEM_STORAGE_KEY || 'shelem-app-state';
    const db = {
        persist: () => {
            try {
                const { history, modalStack, ...stateToSave } = state;
                localStorage.setItem(STORAGE_KEY, JSON.stringify(stateToSave));
            } catch (e) {
                console.error("Error saving to localStorage", e);
            }
        },
        save: () => { db.persist(); window.ShelemSync && window.ShelemSync.notify(); },
        load: () => {
            const savedState = localStorage.getItem(STORAGE_KEY);
            if (savedState) {
                try {
                    const parsedState = JSON.parse(savedState);
                    if (parsedState && Array.isArray(parsedState.games)) {
                        state = { ...state, ...parsedState };
                    }
                    // drop the old built-in suggestions, make sure the new ones exist
                    const mine = (state.recentPlayers || []).filter(n => !OLD_DEFAULT_PLAYERS.includes(n)).map(normalizeName);
                    state.recentPlayers = [...new Set([...mine, ...DEFAULT_PLAYERS])].slice(0, 20);
                } catch (e) {
                    console.error("Error parsing state from localStorage", e);
                }
            }
        }
    };

    // Admin read-only copies of other users' games (never saved / synced)
    let viewGames = [];
    const findGame = (id) => state.games.find(g => g.id === id) || viewGames.find(g => g.id === id);

    // Bridge used by auth.js to merge games coming from the server
    window.ShelemBridge = {
        getGames: () => state.games,
        showAdminGames: (rows) => showAdminGamesModal(rows),
        setGames: (games) => {
            reopenStaleFinished(games);
            state.games = games;
            db.persist();
            const cur = state.history[state.history.length - 1];
            if (!cur || cur.page === 'home-page') renderHomePage();
            else if (cur.page === 'game-page' && cur.context && !state.games.some(g => g.id === cur.context.gameId)) { state.history = [{ page: 'home-page', context: null }]; updateUI('home-page'); }
        },
    };

    // --- THEME ---
    const themeToggle = document.getElementById('theme-toggle');
    themeToggle.addEventListener('click', () => {
        const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        localStorage.setItem('shelem-theme', next);
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'dark' ? '#171a22' : '#4f46e5');
        const cur = state.history[state.history.length - 1];
        if (cur && cur.page === 'game-page' && cur.context) renderGamePage(cur.context.gameId);
    });

    // --- DOM ELEMENTS ---
    const mainContent = document.getElementById('main-content');
    const pages = document.querySelectorAll('.page');
    const modalContainer = document.getElementById('modal-container');
    const modalContent = document.querySelector('.modal-content');
    const backButton = document.getElementById('back-button');
    const appHeader = document.getElementById('app-header');

    // --- BADGE DATA ---
    const badgeData = {
        // Hakem Badges
        shelem_kar: { name: 'شلم‌کار', description: 'حاکمی که توانسته حداقل یک بار شلم کند.', type: 'hakem', permanent: true },
        shelem_kar_azam: { name: 'شلم‌کار اعظم', description: 'حاکمی که در مجموع دست‌هایی که شلم کرده، بیشترین امتیاز را برای تیمش گرفته است. (این نشان فقط در صورتی اهدا می‌شود که بیش از یک نفر نشان «شلم‌کار» را داشته باشند.)', type: 'hakem' },
        manfi_khor: { name: 'منفی‌خور', description: 'حاکمی که حداقل یک بار منفی خورده است.', type: 'hakem', permanent: true },
        manfi_khor_azam: { name: 'منفی‌خور اعظم', description: 'حاکمی که در مجموع دست‌هایی که منفی خورده بیشترین امتیاز منفی را گرفته است. (این نشان فقط در صورتی اهدا می‌شود که بیش از یک نفر نشان «منفی‌خور» را داشته باشند.)', type: 'hakem' },
        yasa_khor: { name: 'یاساخور', description: 'حاکمی که حداقل یک بار یاسا شده است.', type: 'hakem', permanent: true },
        yasa_khor_azam: { name: 'یاساخور اعظم', description: 'حاکمی که در زمان‌های یاسا خوردن بیشترین امتیاز منفی را گرفته. (این نشان فقط در صورتی اهدا می‌شود که بیش از یک نفر نشان «یاساخور» را داشته باشند.)', type: 'hakem' },
        agha_balatar: { name: 'آقا بالاتر', description: 'کسی که در بین دست‌های موفق، بیشترین امتیاز را تعهد کرده. (به شرط تعهد بالای ۱۳۰ و منحصر به فرد بودن)', type: 'hakem' },
        gonde_gooz_azam: { name: 'گنده‌گوز اعظم', description: 'تنها حاکمی که در بین دست‌های ناموفق بالاترین تعهد را داشته و تعهدش از ۱۳۵ بیشتر بوده است.', type: 'hakem' },
        khoshshans_milimetri: { name: 'خوش‌شانس میلی‌متری', description: 'کسی که در میانگین دفعاتی که حکومت موفق داشته با کمترین اختلاف (کمتر از ۱۰) نسبت به مقدار تعهد خود برنده شده است.', type: 'hakem' },
        mazad_chi: { name: 'مازادچی', description: 'کسی که در میانگین دفعاتی که حکومت موفق داشته با بیشترین اختلاف (بیشتر از ۳۰) نسبت به مقدار تعهد خود برنده شده.', type: 'hakem' },
        badshans_milimetri: { name: 'بدشانس میلی‌متری', description: 'کسی که در میانگین دفعاتی که حکومت ناموفق داشته با کمترین اختلاف (کمتر از ۱۰) نسبت به مقدار تعهد خود بازنده شده.', type: 'hakem' },
        doshman_shad_kon: { name: 'دشمن‌شادکن', description: 'کسی که در مجموع دفعاتی که حاکم بوده، بیشتر از اینکه برای تیمش سود داشته باشد، ضرر زده است.', type: 'hakem' },
        soltan_hokm: { name: 'سلطان حکم', description: 'کسی که بیشتر از حاکمان دیگر (و حداقل ۳ بار) «حکم» گفته است.', type: 'hakem' },
        soltan_nars: { name: 'سلطان نرس', description: 'کسی که بیشتر از حاکمان دیگر (و حداقل ۳ بار) «نرس» گفته است.', type: 'hakem' },
        nim_soltan_hokm: { name: 'نیم‌سلطان حکم', description: 'به همراه دیگران، بیشترین تعداد «حکم» را (حداقل ۳ بار) گفته است.', type: 'hakem' },
        nim_soltan_nars: { name: 'نیم‌سلطان نرس', description: 'به همراه دیگران، بیشترین تعداد «نرس» را (حداقل ۳ بار) گفته است.', type: 'hakem' },
        super_hakem: { name: 'سوپر حاکم', description: 'کسی که حداقل سه بار حاکم بوده و در مجموع دفعاتی که حاکم شده بیشترین امتیاز را گرفته است.', type: 'hakem' },
        super_manfi_khor: { name: 'سوپر منفی‌خور', description: 'کسی که حداقل سه بار حاکم بوده و در مجموع کمترین امتیاز (منفی) را کسب کرده است.', type: 'hakem' },
        bi_bakht: { name: 'بی‌باخت', description: 'حاکمی که حداقل ۳ بار حاکم شده و تا الان حتی یک بار هم منفی نخورده است.', type: 'hakem' },
        ghomar_baz: { name: 'قمارباز', description: 'حاکمی که حداقل ۲ بار تعهد ۱۴۵ یا بیشتر گرفته است (چه ببرد چه ببازد).', type: 'hakem' },
        mohtat: { name: 'محتاط', description: 'حاکمی که حداقل ۴ بار حاکم شده، میانگین تعهدش ۱۲۵ یا کمتر است و هیچ‌وقت منفی نخورده.', type: 'hakem' },
        daghigh_zan: { name: 'دقیق‌زن', description: 'حاکمی که حداقل یک بار دقیقاً به اندازه‌ی تعهدش امتیاز گرفته (بدون حتی یک امتیاز اضافه).', type: 'hakem' },
        seh_taei: { name: 'سه‌تایی پشت‌سرهم', description: 'حاکمی که ۳ بار پشت‌سرهم (در دست‌هایی که خودش حاکم بوده) برده است.', type: 'hakem' },
        majara_joo: { name: 'ماجراجو', description: 'حاکمی که حداقل یک بار تعهد ۱۴۰ یا بیشتر گرفته و حریف ۵۰ امتیاز یا بیشتر گرفته است.', type: 'hakem' },
        chal_kon: { name: 'چال‌کن', description: 'بازیکنی که در یک دست، حاکم حریف حداکثر ۳۰ امتیاز گرفته و تیم او ۶۰ امتیاز یا بیشتر گرفته است.', type: 'hakem' },
        sefid: { name: 'سفید', description: 'حاکمی که تعهد ۱۵۵ یا بیشتر گفته، شلم نکرده، حریف حتی چند امتیاز گرفته و خودش منفی نخورده است.', type: 'hakem' },
        bad_nars: { name: 'بد نرس', description: 'حاکمی که «نرس» گفته و در همان دست حریف ۶۰ امتیاز یا بیشتر گرفته است.', type: 'hakem' },
        // Dealer Badges
        dast_tala: { name: 'دست طلا', description: 'تنها کسی که حداقل سه بار دست داده و در مجموع تفاضل امتیاز تیمش از حریف مثبت و بیشترین بوده است.', type: 'dealer' },
        dast_siah: { name: 'دست‌سیاه', description: 'تنها کسی که حداقل سه بار دست داده و در مجموع تفاضل امتیاز تیمش از حریف منفی و کمترین بوده است.', type: 'dealer' },
        kabous_dealer: { name: 'کابوس پاسور', description: 'پاسوری که حداقل ۳ بار دست داده و تیمش در تمام آن دست‌ها باخته است.', type: 'dealer' },
        // End-of-game awards (calculated when a game finishes; shown in the game analysis, not stored)
        mvp_bazi: { name: 'ستاره بازی', description: 'جایزه پایان بازی: بهترین حاکمِ تیم برنده (بیشترین مجموع امتیاز حکومت، با حداقل ۲ بار حاکم شدن).', type: 'award' },
        comeback_award: { name: 'قهرمان بازگشت', description: 'جایزه پایان بازی: تیم برنده‌ای که با جبران عقب‌ماندگی حداقل ۱۵ درصد هدف بازی، پیروز شد.', type: 'award' },
        shelem_star: { name: 'ستاره شلم', description: 'جایزه پایان بازی: بازیکنی که در این بازی بیشترین شلم را زده (حداقل یک شلم و منحصر به فرد).', type: 'award' },
        khosh_ghadam: { name: 'پاسور خوش‌قدم', description: 'جایزه پایان بازی: پاسوری که تیمش در دست‌های او بیشترین اختلاف امتیاز مثبت را داشته (حداقل ۲ بار پاسور).', type: 'award' },
        // Team Badges
        shekarchi_hakem: { name: 'شکارچی حاکم', description: 'تیمی که بیشتر از همه (و حداقل ۳ بار) تعهد حاکم حریف را شکسته است.', type: 'team' },
        be_khodet_bia: { name: 'به خودت بیا!', description: 'تیمی که امتیازش از تیم حریف کمتر است و اختلاف امتیازها بیشتر از ۳۵ درصد هدف بازی است.', type: 'team' },
        shoma_mitoonid: { name: 'شما می‌تونید!', description: 'تیمی که قبلا نشان «به خودت بیا» داشته، اما حالا فاصله‌اش با حریف کم شده.', type: 'team' },
        bazgasht_ghahremanane: { name: 'بازگشت قهرمانانه', description: 'تیمی که قبلا عقب بوده اما الان از حریف جلو افتاده است.', type: 'team', permanent: true },
    };

    // --- HELPERS ---
    const toPersianDigits = (str) => {
        if (str === null || str === undefined) return '';
        const persian = { '0': '۰', '1': '۱', '2': '۲', '3': '۳', '4': '۴', '5': '۵', '6': '۶', '7': '۷', '8': '۸', '9': '۹' };
        return String(str).replace(/[0-9]/g, (w) => persian[w]).replace(/-([۰-۹][۰-۹.٫]*)/g, '\u202A-$1\u202C');
    };
    // Best-effort Latin -> Persian transliteration for player names (display only).
    // Names with no Latin letters are returned unchanged.
    // Known names are looked up first (case-insensitive); anything else falls back to the rule-based mapping below.
    const PERSIAN_NAMES = {
        iman: 'ایمان', sanaz: 'ساناز', reza: 'رضا', hanieh: 'هانیه', hanie: 'هانیه', haniyeh: 'هانیه', saeid: 'سعید', saeed: 'سعید', said: 'سعید',
        roya: 'رویا', hosein: 'حسین', hossein: 'حسین', hosain: 'حسین', hussein: 'حسین', sahar: 'سحر', mahsa: 'مهسا',
        ali: 'علی', mohammad: 'محمد', mohamad: 'محمد', mahdi: 'مهدی', amir: 'امیر', sara: 'سارا', maryam: 'مریم', fatemeh: 'فاطمه',
        zahra: 'زهرا', hasan: 'حسن', hassan: 'حسن', omid: 'امید', nima: 'نیما', milad: 'میلاد', masoud: 'مسعود', abbas: 'عباس'
    };
    const toPersianName = (name) => {
        if (!name || !/[A-Za-z]/.test(name)) return name;
        const known = PERSIAN_NAMES[name.trim().toLowerCase()];
        if (known) return known;
        const digraphs = { kh: 'خ', sh: 'ش', ch: 'چ', gh: 'ق', zh: 'ژ', th: 'ت', ph: 'ف', ee: 'ی', oo: 'و', aa: 'ا', ou: 'و', ei: 'ی', ai: 'ای' };
        const single = { a: 'ا', b: 'ب', c: 'ک', d: 'د', e: 'ه', f: 'ف', g: 'گ', h: 'ه', i: 'ی', j: 'ج', k: 'ک', l: 'ل', m: 'م', n: 'ن', o: 'و', p: 'پ', q: 'ق', r: 'ر', s: 'س', t: 'ت', u: 'و', v: 'و', w: 'و', x: 'کس', y: 'ی', z: 'ز' };
        const vowels = 'aeiouy';
        return name.split(/(\s+)/).map(word => {
            const lower = word.toLowerCase();
            if (!/[a-z]/.test(lower)) return word;
            let out = '';
            for (let i = 0; i < lower.length;) {
                const two = lower.substr(i, 2);
                const ch = lower[i];
                if (digraphs[two]) { out += digraphs[two]; i += 2; continue; }
                if (single[ch]) {
                    // Vowels in the middle of a word are usually short (not written): skip a/e/o/u there,
                    // keep them at the start (as ا) and at the end (a -> ا, e -> ه, o/u -> و, i/y -> ی).
                    const isVowel = vowels.includes(ch);
                    const atStart = i === 0, atEnd = i === lower.length - 1;
                    if (isVowel && !atStart && !atEnd && 'aeo'.includes(ch)) { i++; continue; }
                    if (ch === 'e' && atEnd) { out += 'ه'; i++; continue; }
                    if (atStart && 'eou'.includes(ch)) { out += 'ا'; i++; continue; }
                    if (i > 0 && lower[i - 1] === ch && !isVowel) { i++; continue; } // collapse doubled consonants
                    out += single[ch];
                } else if (/[0-9]/.test(ch)) {
                    out += toPersianDigits(ch);
                }
                i++;
            }
            return out;
        }).join('');
    };
    const generateUUID = () => crypto.randomUUID();

    // --- NAVIGATION & HISTORY MANAGEMENT ---
    const updateUI = (pageId, context) => {
        pages.forEach(p => p.classList.remove('active'));
        const page = document.getElementById(pageId);
        if (page) {
            page.classList.add('active');
        }

        if (pageId === 'home-page') {
            renderHomePage();
            backButton.classList.add('hidden');
            document.getElementById('footer-menu').style.display = 'flex';
        } else {
            backButton.classList.remove('hidden');
            document.getElementById('footer-menu').style.display = 'none';
        }

        if (pageId === 'game-page' && context && context.gameId) renderGamePage(context.gameId);
        if (pageId === 'history-page' && context && context.gameId) renderHistoryPage(context.gameId);
    };

    const navigateTo = (pageId, context = null) => {
        state.history.push({ page: pageId, context });
        updateUI(pageId, context);
        window.scrollTo(0, 0);
    };

    backButton.addEventListener('click', () => {
        if (state.history.length > 1) {
            state.history.pop();
            const previousView = state.history[state.history.length - 1];
            updateUI(previousView.page, previousView.context);
        }
    });

    // --- MODAL MANAGEMENT ---
    const openModal = (htmlContent, onOpen) => {
        modalContent.innerHTML = htmlContent;
        modalContainer.classList.remove('hidden');
        document.body.style.overflow = 'hidden';
        if (onOpen) onOpen();
    };

    const closeModal = () => {
        const previousHTML = state.modalStack.pop();
        if (previousHTML) {
            modalContent.innerHTML = previousHTML;
        } else {
            modalContainer.classList.add('hidden');
            document.body.style.overflow = 'auto';
            modalContent.innerHTML = '';
        }
    };

    modalContainer.addEventListener('click', (e) => {
        if (e.target.classList.contains('modal-overlay') || e.target.closest('.modal-close-btn')) {
            closeModal();
        }
    });

    // --- DATE & TIME HELPERS ---
    const getPersianDateWithDay = (timestamp) => {
        return `${moment(timestamp).format('dddd jD jMMMM jYYYY')}`;
    };
     const getPersianDateTime = (timestamp) => {
        return toPersianDigits(moment(timestamp).format('dddd jD jMMMM jYYYY [ساعت] HH:mm'));
    };

    const getRelativeTimeWithDay = (timestamp) => {
        const now = moment();
        const date = moment(timestamp);
        const diffDays = now.startOf('day').diff(date.startOf('day'), 'days');
        const dayName = `(${moment(timestamp).format('dddd')})`;

        if (diffDays < 1 && now.isSame(date, 'day')) return `امروز ${dayName}`;
        if (diffDays === 1) return `دیروز ${dayName}`;
        if (diffDays < 10) return `${toPersianDigits(diffDays)} روز پیش ${dayName}`;
        return getPersianDateWithDay(timestamp);
    };
    
    // --- BADGE RENDERING ---
    const renderBadges = (badges, type) => {
        if (!badges || badges.length === 0) return '';
        return badges.map(badgeId => {
            const badge = badgeData[badgeId];
            if (!badge) return '';
            return `<span class="badge-chip badge-${type}" data-badge-id="${badgeId}">${badge.name}</span>`;
        }).join('');
    };

    const renderRulesBadges = () => {
        const container = document.getElementById('badges-list-in-rules');
        if (!container) return;

        let html = '<div class="badges-rules-grid">';
        for (const badgeId in badgeData) {
            const badge = badgeData[badgeId];
            html += `
                <div class="badge-rule-item">
                    <span class="badge-chip badge-${badge.type}" data-badge-id="${badgeId}">${badge.name}</span>
                    <p>${badge.description}</p>
                </div>
            `;
        }
        html += '</div>';
        container.innerHTML = html;
    };


    // --- RENDERING FUNCTIONS ---
    const renderHomePage = () => {
        const gamesListContainer = document.getElementById('games-list-container');
        const noGamesPlaceholder = document.getElementById('no-games-placeholder');
        gamesListContainer.innerHTML = '';

        if (!state.games || state.games.length === 0) {
            noGamesPlaceholder.style.display = 'block';
        } else {
            noGamesPlaceholder.style.display = 'none';
            const sortedGames = [...state.games].sort((a, b) => b.lastActivity - a.lastActivity);

            sortedGames.forEach(game => {
                const team1Score = game.hands.reduce((acc, hand) => acc + hand.scores.team1, 0);
                const team2Score = game.hands.reduce((acc, hand) => acc + hand.scores.team2, 0);
                const progress1 = Math.max(0, Math.min(100, (team1Score / game.targetScore) * 100));
                const progress2 = Math.max(0, Math.min(100, (team2Score / game.targetScore) * 100));

                const card = document.createElement('div');
                card.className = `game-card ${game.isFinished ? 'finished' : ''}`;
                card.dataset.gameId = game.id;
                card.innerHTML = `
                    <div class="card-header">
                        <div>
                            <span class="game-title">${game.name}</span>
                            ${game.isFinished ? '<span class="game-status">پایان یافته</span>' : ''}
                        </div>
                        <button class="delete-game-btn" data-game-id="${game.id}">
                           <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>
                        </button>
                    </div>
                    <div class="card-body">
                        <div class="card-meta">
                            <div class="meta-item">
                                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                                <span>ایجاد: ${getRelativeTimeWithDay(game.createdAt)}</span>
                            </div>
                            <div class="meta-item">
                                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19.94 18.94a10 10 0 1 1 1.41-1.41l3.32 3.32a1 1 0 0 1-1.41 1.41zM10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16z"></path></svg>
                                <span>هدف: <span class="score-value">${toPersianDigits(game.targetScore)}</span> امتیاز</span>
                            </div>
                        </div>
                        <div class="team-score-card">
                            <div class="team-info">
                                <span class="team-names">${teamLabel(game, 'team1')}</span>
                                <span class="team-score score-value ${team1Score < 0 ? 'negative' : team1Score === 0 ? 'zero' : ''}">${team1Score === 0 ? 'صفر' : toPersianDigits(team1Score)}</span>
                            </div>
                            <div class="score-progress"><div class="progress-bar" style="width: ${progress1}%;"></div></div>
                        </div>
                        <div class="team-score-card">
                            <div class="team-info">
                                <span class="team-names">${teamLabel(game, 'team2')}</span>
                                <span class="team-score score-value ${team2Score < 0 ? 'negative' : team2Score === 0 ? 'zero' : ''}">${team2Score === 0 ? 'صفر' : toPersianDigits(team2Score)}</span>
                            </div>
                             <div class="score-progress"><div class="progress-bar" style="width: ${progress2}%;"></div></div>
                        </div>
                    </div>
                    <div class="card-footer">
                        <div class="meta-item">
                           <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>
                           <span>${toPersianDigits(game.hands.length)} دست بازی شده</span>
                        </div>
                         <div class="meta-item">
                            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
                            <span>آخرین فعالیت: ${getRelativeTimeWithDay(game.lastActivity)}</span>
                        </div>
                    </div>
                `;
                card.addEventListener('click', (e) => {
                    if (!e.target.closest('.delete-game-btn')) {
                        state.activeGameId = game.id;
                        navigateTo('game-page', { gameId: game.id });
                    }
                });
                gamesListContainer.appendChild(card);
            });
        }
    };
    
    const renderGamePage = (gameId) => {
        const game = findGame(gameId);
        if (!game) {
            navigateTo('home-page');
            return;
        }

        const gamePage = document.getElementById('game-page');
        gamePage.classList.toggle('readonly-view', !!game._readOnly);
        document.getElementById('history-page').classList.toggle('readonly-view', !!game._readOnly);
        const team1Score = game.hands.reduce((acc, hand) => acc + hand.scores.team1, 0);
        const team2Score = game.hands.reduce((acc, hand) => acc + hand.scores.team2, 0);
        const remaining1 = game.targetScore - team1Score;
        const remaining2 = game.targetScore - team2Score;
        const currentHand = game.currentHand;
        
        const team1Badges = game.badges?.teams?.team1 || [];
        const team2Badges = game.badges?.teams?.team2 || [];
        
        let currentHandHTML = '';
        if (game.isFinished) {
            let winnerTeam, winnerScore, loserTeam, loserScore;
            if (team1Score > team2Score) {
                winnerTeam = teamLabel(game, 'team1');
                winnerScore = team1Score;
                loserTeam = teamLabel(game, 'team2');
                loserScore = team2Score;
            } else {
                winnerTeam = teamLabel(game, 'team2');
                winnerScore = team2Score;
                loserTeam = teamLabel(game, 'team1');
                loserScore = team1Score;
            }
    
            const diff = winnerScore - loserScore;
            const diffPercent = diff / game.targetScore;
            let verb = 'شکست دادند';
            if (diffPercent > 0.35) {
                verb = 'مقتدرانه شکست دادند';
            } else if (diffPercent < 0.10) {
                verb = 'میلی‌متری شکست دادند';
            }
    
            currentHandHTML = `
                <div class="current-hand-box">
                    <p style="font-size: 1.5rem; font-weight: 700; margin-bottom: 0.5rem;">بازی تمام شده</p>
                    <p style="font-size: 1rem; font-weight: normal; line-height: 1.8;">
                        ${winnerTeam} با امتیاز <span class="score-value">${toPersianDigits(winnerScore)}</span> بر <span class="score-value">${toPersianDigits(loserScore)}</span> ${loserTeam} را ${verb}.
                        ${game.finishReason === 'gap' ? '<br><small>(اختلاف امتیاز به سقف بازی رسید)</small>' : ''}
                    </p>
                </div>
                ${renderGameAnalysis(game)}
            `;
        } else if (currentHand) {
            const nonHakemTeamPlayers = getTeamPlayers(game, getOppositeTeam(game, currentHand.hakem)).map(p => toPersianName(game.players[p]));
            const pointsToFail = 165 - currentHand.commitment + 5;
            currentHandHTML = `
                <div class="current-hand-box">
                    <p style="font-size: 1.2rem; font-weight: 500;">
                        <strong>حاکم:</strong> ${toPersianName(game.players[currentHand.hakem])} (<span class="score-value">${toPersianDigits(currentHand.commitment)}</span> امتیاز)
                        ${currentHand.suit ? `<strong>${getHokmLabel(currentHand.suit)}</strong>` : ''}
                        <br>
                        <span style="font-size: 1rem; font-weight: normal;">اگر ${nonHakemTeamPlayers.join(' و ')} <span class="score-value">${toPersianDigits(pointsToFail)}</span> امتیاز بگیرند، حاکم منفی می‌خورد.</span>
                    </p>
                    <div class="btn-group">
                        <button class="btn btn-primary" id="register-score-btn">ثبت امتیاز این دست</button>
                        <button class="btn btn-secondary" id="edit-hand-btn">اصلاح اطلاعات</button>
                    </div>
                </div>
            `;
        } else {
            const nextDealer = toPersianName(game.players[getNextDealer(game)]);
            
            let lastHandInfo = '';
            if (game.hands.length > 0) {
                const lastHand = game.hands[game.hands.length - 1];
                const hakemTeam = getTeam(game, lastHand.hakem);
                const opponentTeam = getOppositeTeam(game, lastHand.hakem);
                const hakemPlayers = getTeamPlayers(game, hakemTeam).map(p => toPersianName(game.players[p]));
                const opponentPlayers = getTeamPlayers(game, opponentTeam).map(p => toPersianName(game.players[p]));
                const hakemScore = lastHand.scores[hakemTeam];
                const opponentScore = lastHand.scores[opponentTeam];

                lastHandInfo = `در دست قبل ${opponentPlayers.join(' و ')} <span class="score-value">${toPersianDigits(opponentScore)}</span> امتیاز گرفتند و ${hakemPlayers.join(' و ')} <span class="score-value ${hakemScore < 0 ? 'score-negative' : 'score-positive'}">${toPersianDigits(Math.abs(hakemScore))}</span> امتیاز ${hakemScore < 0 ? 'منفی' : 'مثبت'} گرفتند.`;
            } else {
                lastHandInfo = `بازی تا <span class="score-value">${toPersianDigits(game.targetScore)}</span> امتیاز است.`;
            }

            currentHandHTML = `
                 <div class="current-hand-box">
                    <h3>${lastHandInfo}</h3>
                    <p>نوبت ${nextDealer} است که کارت‌ها را پخش کند.</p>
                    <button class="btn btn-primary" id="start-new-hand-btn">شروع دست جدید</button>
                    <button class="btn btn-secondary" id="change-dealer-btn">تغییر پاسور</button>
                </div>
            `;
        }

        gamePage.innerHTML = `
            ${game._readOnly ? `<div class="ro-banner">👁 بازی «${game._owner}» · فقط مشاهده</div>` : ''}
            <h2>${game.name}</h2>
            <div class="game-header-info">
                <div class="meta-item">
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19.94 18.94a10 10 0 1 1 1.41-1.41l3.32 3.32a1 1 0 0 1-1.41 1.41zM10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16z"></path></svg>
                    <span><strong>هدف:</strong> <span class="score-value">${toPersianDigits(game.targetScore)}</span> امتیاز</span>
                    <a href="#" class="details-toggle" style="margin-right: auto;">نمایش جزئیات بیشتر</a>
                </div>
                <div class="extra-details hidden">
                     <div class="meta-item">
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                        <span><strong>شروع:</strong> ${getPersianDateTime(game.createdAt)}</span>
                     </div>
                     <div class="meta-item">
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
                        <span><strong>آخرین فعالیت:</strong> ${getPersianDateTime(game.lastActivity)}</span>
                     </div>
                     ${game.description ? `<p class="game-description"><strong>توضیحات:</strong> ${game.description}</p>` : ''}
                     <div class="player-setup-grid" style="margin-top: 1.5rem;">
                        <div class="player-btn filled" style="cursor:pointer" title="برای تغییر نام لمس کنید" data-player="p1">${toPersianName(game.players.p1)}</div>
                        <div class="player-btn filled" style="cursor:pointer" title="برای تغییر نام لمس کنید" data-player="p2">${toPersianName(game.players.p2)}</div>
                        <div class="player-btn filled" style="cursor:pointer" title="برای تغییر نام لمس کنید" data-player="p3">${toPersianName(game.players.p3)}</div>
                        <div class="player-btn filled" style="cursor:pointer" title="برای تغییر نام لمس کنید" data-player="p4">${toPersianName(game.players.p4)}</div>
                        <div class="table-center">
                            <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>
                        </div>
                    </div>
                </div>
            </div>
            
            ${currentHandHTML}

            <div class="game-scores-display">
                <div class="team-score-card">
                    <div class="team-info">
                        <div class="team-names-badges">
                            <span class="team-names">${teamLabel(game, 'team1')}</span><button class="edit-team-btn" data-edit-teams="1" title="ویرایش نام تیم">✎</button>
                            <div class="badges-container">${renderBadges(team1Badges, 'team')}</div>
                        </div>
                        <span class="team-score score-value ${team1Score < 0 ? 'negative' : team1Score === 0 ? 'zero' : ''}">${team1Score === 0 ? 'صفر' : toPersianDigits(team1Score)}</span>
                    </div>
                    <div class="points-to-target">${remaining1 > 0 ? `${toPersianDigits(remaining1)} امتیاز تا هدف` : 'به امتیاز هدف رسیده'}</div>
                    <div class="score-progress"><div class="progress-bar" style="width: ${Math.max(0, (team1Score / game.targetScore) * 100)}%;"></div></div>
                </div>
                <div class="team-score-card">
                    <div class="team-info">
                         <div class="team-names-badges">
                            <span class="team-names">${teamLabel(game, 'team2')}</span><button class="edit-team-btn" data-edit-teams="1" title="ویرایش نام تیم">✎</button>
                            <div class="badges-container">${renderBadges(team2Badges, 'team')}</div>
                        </div>
                        <span class="team-score score-value ${team2Score < 0 ? 'negative' : team2Score === 0 ? 'zero' : ''}">${team2Score === 0 ? 'صفر' : toPersianDigits(team2Score)}</span>
                    </div>
                    <div class="points-to-target">${remaining2 > 0 ? `${toPersianDigits(remaining2)} امتیاز تا هدف` : 'به امتیاز هدف رسیده'}</div>
                    <div class="score-progress"><div class="progress-bar" style="width: ${Math.max(0, (team2Score / game.targetScore) * 100)}%;"></div></div>
                </div>
            </div>

            <button class="btn" id="history-btn">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 8h10M7 12h10M7 16h4"/></svg>
                تاریخچه دست‌ها
            </button>

            <div class="stats-section">
                <h3>آمار کلی بازی</h3>
                <div class="stats-grid">
                    <div class="chart-wrapper full-width-chart">
                         <canvas id="score-chart"></canvas>
                    </div>
                    <div class="chart-wrapper full-width-chart">
                        <canvas id="hand-chart"></canvas>
                    </div>
                    <div class="chart-wrapper">
                        <canvas id="agg-commitment-chart"></canvas>
                    </div>
                    <div class="chart-wrapper">
                        <canvas id="agg-suit-chart"></canvas>
                    </div>
                    <div class="chart-wrapper">
                        <canvas id="agg-hakem-success-chart"></canvas>
                    </div>
                    <div class="chart-wrapper">
                        <canvas id="agg-points-chart"></canvas>
                    </div>
                </div>

                <h3>آمار حاکمان</h3>
                <div id="hakem-stats"></div>
                <h3>آمار پاسورها</h3>
                <div id="dealer-stats"></div>
            </div>
            
            <button class="btn btn-secondary btn-full" id="export-game-btn" style="margin-top: 1rem;">
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                دانلود خروجی این بازی
            </button>
        `;
        
        setupCharts(game);
        renderStats(game);

        const startNewHandBtn = document.getElementById('start-new-hand-btn');
        if(startNewHandBtn) startNewHandBtn.addEventListener('click', () => showNewHandModal(gameId, 'hakem'));

        document.querySelectorAll('[data-edit-teams]').forEach(b => b.addEventListener('click', () => showEditTeamNamesModal(gameId)));

        const changeDealerBtn = document.getElementById('change-dealer-btn');
        if (changeDealerBtn) changeDealerBtn.addEventListener('click', () => showChangeDealerModal(gameId));

        const registerScoreBtn = document.getElementById('register-score-btn');
        if(registerScoreBtn) registerScoreBtn.addEventListener('click', () => showRegisterScoreModal(gameId));
        
        const editHandBtn = document.getElementById('edit-hand-btn');
        if(editHandBtn) editHandBtn.addEventListener('click', () => showNewHandModal(gameId, 'hakem', true));

        if (!game._readOnly) document.querySelectorAll('.extra-details .player-btn[data-player]').forEach(btn => {
            btn.addEventListener('click', () => {
                const key = btn.dataset.player;
                showPlayerNameModal(game.players[key], (newName) => {
                    game.players[key] = newName;
                    game.lastActivity = Date.now();
                    db.save();
                    closeModal();
                    renderGamePage(gameId);
                    document.querySelector('.extra-details')?.classList.remove('hidden');
                    const t = document.querySelector('.details-toggle'); if (t) t.textContent = 'نمایش جزئیات کمتر';
                });
            });
        });

        document.querySelector('.details-toggle').addEventListener('click', (e) => {
            e.preventDefault();
            const details = document.querySelector('.extra-details');
            details.classList.toggle('hidden');
            e.target.textContent = details.classList.contains('hidden') ? 'نمایش جزئیات بیشتر' : 'نمایش جزئیات کمتر';
        });
        
        document.getElementById('history-btn').addEventListener('click', () => navigateTo('history-page', { gameId }));
        document.getElementById('export-game-btn').addEventListener('click', () => exportSingleGame(gameId));
    };

    const renderHistoryPage = (gameId) => {
        const game = findGame(gameId);
        const historyPage = document.getElementById('history-page');
        let content = `<h2>تاریخچه دست‌ها</h2>`;

        if (game.hands.length === 0) {
            content += `<div class="placeholder"><p>هنوز دستی بازی نشده است.</p></div>`;
        } else {
            game.hands.forEach((hand, index) => {
                const dealer = toPersianName(game.players[getHandDealer(game, hand, index)]);
                const hakemTeam = getTeam(game, hand.hakem);
                const opponentTeam = getOppositeTeam(game, hand.hakem);
                const hakemScore = hand.scores[hakemTeam];
                const opponentScore = hand.scores[opponentTeam];

                let hakemStatusClass = hakemScore >= 0 ? 'success' : 'fail';
                let cardStatusClass = hakemScore >= 0 ? 'hakem-success' : 'hakem-failed';
                let specialEventText = '';
                
                const isShelem = hand.hakemScore === 165;
                const isYasa = hakemScore < 0 && hand.hakemScore < 85 && hand.commitment < 165;

                const lockNote = hand.lockedZero ? `<div class="lock-note">🔒 امتیاز حریف (${toPersianDigits(hand.nonHakemScore)}) حساب نشد: حریف بالای ${toPersianDigits(lockThreshold(game))} بود و حاکم موفق شد.</div>` : '';
                if (isShelem) {
                    specialEventText = ' (شلم)';
                    cardStatusClass += ' shelem';
                }
                if (isYasa) {
                    specialEventText = ' (یاسا)';
                    cardStatusClass += ' yasa';
                }
                
                let badgeChangesHTML = '';
                if (hand.badgeChanges && hand.badgeChanges.length > 0) {
                    badgeChangesHTML = `
                        <details class="badge-changes-history">
                            <summary>تغییرات نشان‌ها (${toPersianDigits(hand.badgeChanges.length)})</summary>
                            <ul>
                                ${hand.badgeChanges.map(change => `<li>${change}</li>`).join('')}
                            </ul>
                        </details>
                    `;
                }

                content += `
                    <div class="hand-card ${cardStatusClass}">
                        <div class="hand-card-header">
                            <div>دست ${toPersianDigits(index + 1)} <span>(پاسور: ${dealer})</span></div>
                            <button class="delete-hand-btn" data-hand-index="${index}" title="حذف دست" aria-label="حذف دست">
                                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>
                            </button>
                        </div>
                        <div class="hand-card-body">
                            <span><strong>حاکم:</strong> ${toPersianName(game.players[hand.hakem])}</span>
                            <span><strong>تعهد:</strong> <span class="score-value">${toPersianDigits(hand.commitment)}</span></span>
                            ${hand.suit ? `<span><strong>${getHokmLabel(hand.suit)}</strong></span>` : ''}
                        </div>
                        <div class="hand-card-footer">
                            <div class="score-box score-box-hakem ${hakemStatusClass}">
                                امتیاز حاکم: <span class="score-value">${toPersianDigits(hakemScore)}</span>${specialEventText}
                            </div>
                            <div class="score-box score-box-opponent">
                                امتیاز حریف: <span class="score-value">${toPersianDigits(opponentScore)}</span>
                            </div>
                            ${index === game.hands.length - 1 ? `<button class="btn edit-btn" data-hand-index="${index}">ویرایش</button>` : ''}
                        </div>
                        ${lockNote}
                        ${badgeChangesHTML}
                    </div>
                `;
            });
        }
        historyPage.innerHTML = content;
        
        historyPage.querySelectorAll('.delete-hand-btn').forEach(btn => {
            btn.addEventListener('click', (e) => showDeleteHandModal(gameId, parseInt(e.currentTarget.dataset.handIndex)));
        });

        historyPage.querySelectorAll('.edit-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const handIndex = parseInt(e.target.dataset.handIndex);
                showEditHandModal(gameId, handIndex);
            });
        });
    };
    
    // --- CHARTING ---
    const chartInstances = {};
    const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const palette = () => ({
        text: cssVar('--text-color'), muted: cssVar('--text-muted'), grid: cssVar('--chart-grid'),
        surface: cssVar('--surface'), t1: cssVar('--team1-color'), t2: cssVar('--team2-color'),
        ok: cssVar('--success-color'), bad: cssVar('--danger-color'), primary: cssVar('--primary-color'),
    });
    const faNum = v => toPersianDigits(v);
    const isNarrow = () => window.innerWidth < 480;

    const baseOptions = (c, { title, legend = true, stacked = false } = {}) => ({
        responsive: true,
        maintainAspectRatio: false,
        resizeDelay: 80,
        interaction: { mode: 'index', intersect: false },
        layout: { padding: { top: 2, right: 4, left: 0, bottom: 0 } },
        plugins: {
            title: { display: !!title, text: title, color: c.text, font: { size: isNarrow() ? 12 : 14, weight: '600' }, padding: { bottom: 8 } },
            legend: { display: legend, rtl: true, position: 'bottom', labels: { color: c.muted, usePointStyle: true, boxWidth: 8, boxHeight: 8, font: { size: isNarrow() ? 10 : 12 } } },
            tooltip: { rtl: true, textDirection: 'rtl', titleAlign: 'right', bodyAlign: 'right', backgroundColor: c.surface, titleColor: c.text, bodyColor: c.text, borderColor: c.grid, borderWidth: 1, padding: 10,
                callbacks: { label: (i) => ` ${i.dataset.label}: ${faNum(i.formattedValue.replace(/,/g, ''))}` } },
        },
        scales: {
            x: { stacked, grid: { display: false }, ticks: { color: c.muted, autoSkip: true, maxRotation: 0, maxTicksLimit: isNarrow() ? 6 : 12, font: { size: isNarrow() ? 10 : 12 } } },
            y: { stacked, grid: { color: c.grid }, ticks: { color: c.muted, callback: v => faNum(v), font: { size: isNarrow() ? 10 : 12 } } },
        },
    });

    const mkChart = (id, config) => {
        const el = document.getElementById(id);
        if (!el) return;
        chartInstances[id]?.destroy();
        chartInstances[id] = new Chart(el.getContext('2d'), config);
    };

    const setupCharts = (game) => {
        Object.keys(chartInstances).forEach(k => { chartInstances[k]?.destroy(); delete chartInstances[k]; });
        Chart.defaults.font.family = 'Vazirmatn';
        Chart.defaults.color = cssVar('--text-muted');
        const playerStats = processStats(game);
        createMainScoreChart(game);
        createHandChart(game);
        createAggregateCommitmentChart(playerStats, game);
        createAggregateSuitChart(playerStats, game);
        createAggregateSuccessChart(playerStats, game);
        createAggregatePointsChart(playerStats, game);
        // hide wrappers whose chart has no data; if an odd number of half-width charts remain, let the last one span the row
        const grid = document.querySelector('.stats-grid');
        if (grid) {
            const ws = [...grid.querySelectorAll('.chart-wrapper')];
            ws.forEach(w => { const cv = w.querySelector('canvas'); w.hidden = !(cv && chartInstances[cv.id]); w.classList.remove('span-all'); });
            const half = ws.filter(w => !w.hidden && !w.classList.contains('full-width-chart'));
            if (half.length % 2 === 1) half[half.length - 1].classList.add('span-all');
        }
    };

    const teamNames = (game) => [teamLabel(game, 'team1'), teamLabel(game, 'team2')];

    const createMainScoreChart = (game) => {
        const c = palette();
        const [n1, n2] = teamNames(game);
        const labels = ['۰'], d1 = [0], d2 = [0];
        let t1 = 0, t2 = 0;
        game.hands.forEach((h, i) => { labels.push(faNum(i + 1)); t1 += h.scores.team1; t2 += h.scores.team2; d1.push(t1); d2.push(t2); });
        const lead = Math.max(t1, t2);
        const showTarget = lead >= game.targetScore * 0.5; // early in the game, scale to the data so the lines are readable
        const opts = baseOptions(c, { title: showTarget ? 'روند امتیازات' : `روند امتیازات (هدف ${faNum(game.targetScore)})` });
        opts.scales.y.suggestedMax = (showTarget ? Math.max(game.targetScore, lead) : Math.max(lead, 100)) * 1.1;
        opts.scales.x.title = { display: true, text: 'شمارهٔ دست', color: c.muted, font: { size: 11 } };
        opts.plugins.annotation = { annotations: {
            zero: { type: 'line', yMin: 0, yMax: 0, borderColor: c.muted, borderWidth: 1 },
            target: { type: 'line', yMin: game.targetScore, yMax: game.targetScore, borderColor: c.bad, borderWidth: 1.5, borderDash: [6, 6],
                label: { display: true, content: `هدف ${faNum(game.targetScore)}`, position: 'start', backgroundColor: 'transparent', color: c.bad, font: { size: 11 }, yAdjust: -10 } },
        } };
        if (!showTarget) delete opts.plugins.annotation.annotations.target;
        const ds = (label, data, color) => ({ label, data, borderColor: color, backgroundColor: color, borderWidth: 2.5, pointRadius: game.hands.length > 20 ? 0 : 3, pointHoverRadius: 5, tension: 0.25, fill: false });
        mkChart('score-chart', { type: 'line', data: { labels, datasets: [ds(n1, d1, c.t1), ds(n2, d2, c.t2)] }, options: opts });
    };

    // Per-hand points for each team: shows momentum and big swings
    const createHandChart = (game) => {
        const c = palette();
        const [n1, n2] = teamNames(game);
        const labels = game.hands.map((_, i) => faNum(i + 1));
        const opts = baseOptions(c, { title: 'امتیاز هر دست' });
        mkChart('hand-chart', { type: 'bar', data: { labels, datasets: [
            { label: n1, data: game.hands.map(h => h.scores.team1), backgroundColor: c.t1, borderRadius: 3 },
            { label: n2, data: game.hands.map(h => h.scores.team2), backgroundColor: c.t2, borderRadius: 3 },
        ] }, options: opts });
    };

    const createStackedBarChart = (canvasId, title, labels, successData, failData) => {
        const c = palette();
        const opts = baseOptions(c, { title, stacked: true });
        opts.scales.y.ticks.stepSize = 1;
        opts.scales.y.beginAtZero = true;
        mkChart(canvasId, { type: 'bar', data: { labels, datasets: [
            { label: 'موفق', data: successData, backgroundColor: c.ok, borderRadius: 3, maxBarThickness: 36 },
            { label: 'ناموفق', data: failData, backgroundColor: c.bad, borderRadius: 3, maxBarThickness: 36 },
        ] }, options: opts });
    };

    const createGroupedBarChart = (canvasId, title, labels, data1, data2, label1, label2) => {
        const c = palette();
        const opts = baseOptions(c, { title });
        mkChart(canvasId, { type: 'bar', data: { labels, datasets: [
            { label: label1, data: data1, backgroundColor: data1.map(v => v >= 0 ? c.ok : c.bad), borderRadius: 3, maxBarThickness: 36 },
            { label: label2, data: data2, backgroundColor: c.primary, borderRadius: 3, maxBarThickness: 36 },
        ] }, options: opts });
    };

    const createAggregateCommitmentChart = (playerStats, game) => {
        const st = {};
        game.hands.forEach(hand => {
            const score = hand.scores[getTeam(game, hand.hakem)];
            st[hand.commitment] = st[hand.commitment] || { s: 0, f: 0 };
            score >= 0 ? st[hand.commitment].s++ : st[hand.commitment].f++;
        });
        const keys = Object.keys(st).sort((a, b) => a - b);
        createStackedBarChart('agg-commitment-chart', 'تعهدها', keys.map(faNum), keys.map(k => st[k].s), keys.map(k => st[k].f));
    };

    const createAggregateSuitChart = (playerStats, game) => {
        const wrapper = document.getElementById('agg-suit-chart')?.closest('.chart-wrapper');
        const order = ['hokm', 'nars'];
        const st = { hokm: { s: 0, f: 0 }, nars: { s: 0, f: 0 } };
        let any = false;
        game.hands.forEach(hand => {
            const kind = getHokmKind(hand.suit);
            if (!kind) return;
            any = true;
            hand.scores[getTeam(game, hand.hakem)] >= 0 ? st[kind].s++ : st[kind].f++;
        });
        if (!any) { if (wrapper) wrapper.hidden = true; return; }
        createStackedBarChart('agg-suit-chart', 'حکم‌ها', order.map(getHokmLabel), order.map(x => st[x].s), order.map(x => st[x].f));
    };

    const createAggregateSuccessChart = (playerStats, game) => {
        const v = Object.values(playerStats);
        createStackedBarChart('agg-hakem-success-chart', 'موفقیت حاکم‌ها', v.map(p => p.name), v.map(p => p.successfulHakem), v.map(p => p.hakemCount - p.successfulHakem));
    };

    const createAggregatePointsChart = (playerStats, game) => {
        const v = Object.values(playerStats);
        createGroupedBarChart('agg-points-chart', 'امتیاز در زمان حکومت', v.map(p => p.name), v.map(p => p.pointsFor), v.map(p => p.pointsAgainst), 'امتیاز گرفته', 'امتیاز داده');
    };

    // --- STATS PROCESSING & RENDERING ---
    const processStats = (game) => {
        const playerStats = {};
        Object.keys(game.players).forEach(pKey => {
            playerStats[pKey] = {
                name: toPersianName(game.players[pKey]), hakemCount: 0, successfulHakem: 0, commitments: {},
                suits: { hokm: {s:0, f:0}, nars: {s:0, f:0} },
                dealerCommitments: {}, dealerSuits: { hokm: {s:0, f:0}, nars: {s:0, f:0} },
                pointsFor: 0, pointsAgainst: 0, shelemCount: 0, yasaCount: 0, deals: 0,
                dealsSuccess: 0, dealsFail: 0, dealsShelem: 0, dealsYasa: 0
            };
        });

        game.hands.forEach((hand, index) => {
            const dealerKey = getHandDealer(game, hand, index);
            const hakemKey = hand.hakem;
            const hakemTeam = getTeam(game, hakemKey);
            const hakemScore = hand.scores[hakemTeam];
            const isSuccess = hakemScore >= 0;
            const isShelem = hand.hakemScore === 165;
            const isYasa = hakemScore < 0 && hand.hakemScore < 85 && hand.commitment < 165;

            // Dealer Stats
            playerStats[dealerKey].deals++;
            if (!playerStats[dealerKey].dealerCommitments[hand.commitment]) playerStats[dealerKey].dealerCommitments[hand.commitment] = { s: 0, f: 0 };
            if (isSuccess) {
                playerStats[dealerKey].dealsSuccess++;
                playerStats[dealerKey].dealerCommitments[hand.commitment].s++;
                if (hand.suit) playerStats[dealerKey].dealerSuits[getHokmKind(hand.suit)].s++;
            } else {
                playerStats[dealerKey].dealsFail++;
                playerStats[dealerKey].dealerCommitments[hand.commitment].f++;
                if (hand.suit) playerStats[dealerKey].dealerSuits[getHokmKind(hand.suit)].f++;
            }
            if (isShelem) playerStats[dealerKey].dealsShelem++;
            if (isYasa) playerStats[dealerKey].dealsYasa++;

            // Hakem Stats
            playerStats[hakemKey].hakemCount++;
            if (!playerStats[hakemKey].commitments[hand.commitment]) playerStats[hakemKey].commitments[hand.commitment] = { s: 0, f: 0 };
            if (isSuccess) {
                playerStats[hakemKey].successfulHakem++;
                playerStats[hakemKey].commitments[hand.commitment].s++;
                if (hand.suit) playerStats[hakemKey].suits[getHokmKind(hand.suit)].s++;
            } else {
                playerStats[hakemKey].commitments[hand.commitment].f++;
                if (hand.suit) playerStats[hakemKey].suits[getHokmKind(hand.suit)].f++;
            }
            playerStats[hakemKey].pointsFor += hakemScore;
            playerStats[hakemKey].pointsAgainst += hand.scores[getOppositeTeam(game, hakemKey)];
            if (isShelem) playerStats[hakemKey].shelemCount++;
            if (isYasa) playerStats[hakemKey].yasaCount++;
        });
        return playerStats;
    };

    // averages are shown rounded to the nearest multiple of 5 (ends in 0 or 5)
    const round5 = (v) => Math.round(v / 5) * 5;
    // --- END-OF-GAME ANALYSIS (computed from the hands every time; nothing is stored) ---
    const computeGameAnalysis = (game) => {
        const hands = game.hands || [];
        if (!hands.length) return null;
        const teams = ['team1', 'team2'];
        const other = (t) => (t === 'team1' ? 'team2' : 'team1');
        const winner = checkFinished(game).winner;
        const r = { handCount: hands.length, winner };

        // running totals: lead changes and the deepest deficit each team came back from
        let t1 = 0, t2 = 0, prev = null, leadChanges = 0;
        const deficit = { team1: 0, team2: 0 };
        hands.forEach(h => {
            t1 += h.scores.team1; t2 += h.scores.team2;
            const leader = t1 > t2 ? 'team1' : t2 > t1 ? 'team2' : null;
            if (leader && prev && leader !== prev) leadChanges++;
            if (leader) prev = leader;
            deficit.team1 = Math.max(deficit.team1, t2 - t1);
            deficit.team2 = Math.max(deficit.team2, t1 - t2);
        });
        r.leadChanges = leadChanges;
        r.comeback = winner && deficit[winner] > 0 ? { team: winner, deficit: deficit[winner] } : null;

        r.shelemCount = hands.filter(h => h.hakemScore === 165).length;
        r.yasaCount = hands.filter(h => h.scores[getTeam(game, h.hakem)] < 0 && h.hakemScore < 85 && h.commitment < 165).length;
        r.avgCommitment = round5(hands.reduce((a, h) => a + h.commitment, 0) / hands.length);

        // biggest single hand
        let big = null;
        hands.forEach((h, i) => teams.forEach(t => { if (!big || h.scores[t] > big.score) big = { score: h.scores[t], team: t, hand: i + 1, hakem: h.hakem }; }));
        r.biggestHand = big && big.score > 0 ? big : null;

        // highest commitment that succeeded
        let hc = null;
        hands.forEach((h, i) => { if (h.scores[getTeam(game, h.hakem)] >= 0 && (!hc || h.commitment > hc.commitment)) hc = { commitment: h.commitment, hakem: h.hakem, hand: i + 1 }; });
        r.highestCommit = hc;

        // most common commitment / suit
        const mode = (values) => {
            const cnt = {};
            values.forEach(v => { cnt[v] = (cnt[v] || 0) + 1; });
            const top = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || b - a)[0];
            return top === undefined ? null : { value: top, count: cnt[top] };
        };
        r.commonCommit = mode(hands.map(h => h.commitment));
        const suits = hands.map(h => getHokmKind(h.suit)).filter(Boolean);
        r.commonSuit = suits.length ? mode(suits) : null;

        // longest run of hands won (higher score than the opponent) per team
        const run = { team1: 0, team2: 0 }, cur = { team1: 0, team2: 0 };
        hands.forEach(h => teams.forEach(t => {
            if (h.scores[t] > h.scores[other(t)]) { cur[t]++; run[t] = Math.max(run[t], cur[t]); } else cur[t] = 0;
        }));
        r.streak = run.team1 === run.team2 ? null : (run.team1 > run.team2 ? { team: 'team1', n: run.team1 } : { team: 'team2', n: run.team2 });
        if (r.streak && r.streak.n < 3) r.streak = null;

        // per-player hakem totals and shelems; dealer score difference
        const per = {};
        Object.keys(game.players).forEach(p => { per[p] = { hakemHands: 0, hakemPoints: 0, shelems: 0, deals: 0, dealerDiff: 0 }; });
        hands.forEach((h, i) => {
            const ht = getTeam(game, h.hakem);
            per[h.hakem].hakemHands++; per[h.hakem].hakemPoints += h.scores[ht];
            if (h.hakemScore === 165) per[h.hakem].shelems++;
            const d = getHandDealer(game, h, i);
            per[d].deals++; per[d].dealerDiff += h.scores[getTeam(game, d)] - h.scores[getOppositeTeam(game, d)];
        });
        const uniqueMax = (pick, filter) => {
            const c = Object.keys(per).filter(p => filter(per[p]));
            if (!c.length) return null;
            const best = Math.max(...c.map(p => pick(per[p])));
            const w = c.filter(p => pick(per[p]) === best);
            return w.length === 1 ? { player: w[0], value: best } : null;
        };
        r.bestHakem = uniqueMax(x => x.hakemPoints, x => x.hakemHands >= 2 && x.hakemPoints > 0);
        r.luckyDealer = uniqueMax(x => x.dealerDiff, x => x.deals >= 2 && x.dealerDiff > 0);
        r.shelemStar = uniqueMax(x => x.shelems, x => x.shelems > 0);

        // awards: { awardId: [playerKeys] }
        const awards = {};
        if (winner) {
            const winners = getTeamPlayers(game, winner);
            const cand = winners.filter(p => per[p].hakemHands >= 2 && per[p].hakemPoints > 0);
            if (cand.length) {
                const best = Math.max(...cand.map(p => per[p].hakemPoints));
                const w = cand.filter(p => per[p].hakemPoints === best);
                if (w.length === 1) awards.mvp_bazi = w;
            }
            if (r.comeback && r.comeback.deficit >= 0.15 * game.targetScore) awards.comeback_award = winners.slice();
        }
        if (r.shelemStar) awards.shelem_star = [r.shelemStar.player];
        if (r.luckyDealer) awards.khosh_ghadam = [r.luckyDealer.player];
        r.awards = awards;
        return r;
    };

    const renderGameAnalysis = (game) => {
        const a = computeGameAnalysis(game);
        if (!a) return '';
        const nf = toPersianDigits;
        const pn = (p) => toPersianName(game.players[p]);
        const facts = [];
        if (a.biggestHand) facts.push(`بیشترین امتیاز یک دست: <b>${nf(a.biggestHand.score)}</b> امتیاز برای ${teamLabel(game, a.biggestHand.team)} (دست ${nf(a.biggestHand.hand)}، حاکم ${pn(a.biggestHand.hakem)}).`);
        if (a.comeback) facts.push(`بزرگ‌ترین بازگشت: ${teamLabel(game, a.comeback.team)} از <b>${nf(a.comeback.deficit)}</b> امتیاز عقب‌ماندگی جلو افتاد.`);
        if (a.streak) facts.push(`طولانی‌ترین برد پشت‌سرهم: ${teamLabel(game, a.streak.team)} با <b>${nf(a.streak.n)}</b> دست.`);
        if (a.highestCommit) facts.push(`بالاترین تعهدِ موفق: <b>${nf(a.highestCommit.commitment)}</b> توسط ${pn(a.highestCommit.hakem)} (دست ${nf(a.highestCommit.hand)}).`);
        if (a.commonCommit) facts.push(`پرتکرارترین تعهد: <b>${nf(a.commonCommit.value)}</b> (${nf(a.commonCommit.count)} بار).`);
        if (a.commonSuit) facts.push(`پرتکرارترین حکم: <b>${getHokmLabel(a.commonSuit.value)}</b> (${nf(a.commonSuit.count)} بار).`);
        if (a.bestHakem) facts.push(`بهترین حاکم: ${pn(a.bestHakem.player)} با مجموع <b>${nf(a.bestHakem.value)}</b> امتیاز.`);
        if (a.luckyDealer) facts.push(`خوش‌قدم‌ترین پاسور: ${pn(a.luckyDealer.player)} (اختلاف مثبت <b>${nf(a.luckyDealer.value)}</b> امتیاز).`);

        const awardRows = Object.keys(a.awards).map(id =>
            `<div class="award-row"><span class="badge-chip badge-award" data-badge-id="${id}">${badgeData[id].name}</span><span>${a.awards[id].map(pn).join(' و ')}</span></div>`).join('');

        return `
            <div class="stat-card game-analysis">
                <h4>تحلیل پایان بازی</h4>
                <div class="stat-tiles">
                    ${statTile('دست بازی‌شده', nf(a.handCount))}
                    ${statTile('تغییر پیشتازی', nf(a.leadChanges))}
                    ${statTile('شلم / یاسا', `${nf(a.shelemCount)} / ${nf(a.yasaCount)}`)}
                    ${statTile('میانگین تعهد', nf(a.avgCommitment))}
                </div>
                ${awardRows ? `<div class="awards-box"><strong>جوایز بازی</strong>${awardRows}</div>` : ''}
                ${facts.length ? `<ul class="fact-list">${facts.map(f => `<li>${f}</li>`).join('')}</ul>` : ''}
            </div>`;
    };

    const statTile = (label, value, cls = '') => `<div class="stat-tile ${cls}"><span class="stat-tile-value">${value}</span><span class="stat-tile-label">${label}</span></div>`;
    const statChip = (text, cls = '') => `<span class="stat-chip ${cls}">${text}</span>`;

    const renderStats = (game) => {
        const hakemStatsContainer = document.getElementById('hakem-stats');
        const dealerStatsContainer = document.getElementById('dealer-stats');
        hakemStatsContainer.innerHTML = '';
        dealerStatsContainer.innerHTML = '';
        
        const playerStats = processStats(game);
        const badges = game.badges || {};

        Object.keys(game.players).forEach(pKey => {
            const stats = playerStats[pKey];
            const hakemBadges = badges.hakems?.[pKey] || [];
            const dealerBadges = badges.dealers?.[pKey] || [];

            let hakemCard = '';
            if (stats.hakemCount === 0) {
                hakemCard = `<div class="stat-card stat-empty"><h4>${stats.name} ${renderBadges(hakemBadges, 'hakem')}</h4><p>هیچ وقت حاکم نبوده.</p></div>`;
            } else {
                 const successRate = Math.round((stats.successfulHakem / stats.hakemCount) * 100);
                let successText = '';
                if (stats.successfulHakem === stats.hakemCount) {
                    successText = `هر ${toPersianDigits(stats.successfulHakem)} بار موفق بوده`;
                } else if (stats.successfulHakem > 0) {
                    successText = `${toPersianDigits(stats.successfulHakem)} بار موفق بوده`;
                }
                if (stats.shelemCount > 0) successText += ` (<span class="special-event success">${toPersianDigits(stats.shelemCount)} بار شلم کرده</span>)`;

                let failText = '';
                const failCount = stats.hakemCount - stats.successfulHakem;
                if (failCount === stats.hakemCount) {
                    failText = `هر ${toPersianDigits(failCount)} بار منفی خورده`;
                } else if (failCount > 0) {
                    failText = `${toPersianDigits(failCount)} بار منفی خورده`;
                }
                if (stats.yasaCount > 0) failText += ` (<span class="special-event fail">${toPersianDigits(stats.yasaCount)} بار یاسا شده</span>)`;

                const allCommits = Object.keys(stats.commitments).map(Number);
                const hakemHands = game.hands.filter(h => h.hakem === pKey);
                const hakemScores = hakemHands.map(h => h.scores[getTeam(game, h.hakem)]);

                const commitTotal = allCommits.reduce((acc, c) => acc + c * (stats.commitments[c].s + stats.commitments[c].f), 0);
                const nf = (v) => toPersianDigits(v);
                hakemCard = `
                    <div class="stat-card">
                        <h4>${stats.name} ${renderBadges(hakemBadges, 'hakem')}</h4>
                        <div class="stat-tiles">
                            ${statTile('بار حاکم شده', nf(stats.hakemCount))}
                            ${statTile('موفقیت', nf(successRate) + '٪', successRate > 60 ? 'ok' : 'bad')}
                            ${statTile('میانگین تعهد', nf(round5(commitTotal / stats.hakemCount)))}
                            ${statTile('میانگین امتیاز', nf(round5(stats.pointsFor / stats.hakemCount)))}
                        </div>
                        <div class="success-bar" title="موفق / ناموفق"><div style="width:${successRate}%"></div></div>
                        <div class="stat-chips">
                            ${stats.successfulHakem ? statChip(nf(stats.successfulHakem) + ' بار موفق', 'ok') : ''}
                            ${failCount ? statChip(nf(failCount) + ' بار منفی', 'bad') : ''}
                            ${stats.shelemCount ? statChip(nf(stats.shelemCount) + ' شلم', 'ok') : ''}
                            ${stats.yasaCount ? statChip(nf(stats.yasaCount) + ' یاسا', 'bad') : ''}
                            ${statChip('تعهد: ' + nf(Math.min(...allCommits)) + ' تا ' + nf(Math.max(...allCommits)))}
                            ${statChip('امتیاز حاکم: ' + nf(Math.min(...hakemScores)) + ' تا ' + nf(Math.max(...hakemScores)))}
                            ${statChip('گرفته ' + nf(stats.pointsFor) + ' · داده ' + nf(stats.pointsAgainst))}
                        </div>
                        <div class="individual-stats-grid">
                            <div class="chart-wrapper"><canvas id="hakem-commit-chart-${pKey}"></canvas></div>
                            <div class="chart-wrapper"><canvas id="hakem-suit-chart-${pKey}"></canvas></div>
                        </div>
                    </div>
                `;
            }
            hakemStatsContainer.innerHTML += hakemCard;

            let dealerCard = '';
            if (stats.deals === 0) {
                dealerCard = `<div class="stat-card stat-empty"><h4>${stats.name} ${renderBadges(dealerBadges, 'dealer')}</h4><p>تا حالا پاسور نبوده است.</p></div>`;
            } else {
                 let dealResultText = ``;
                if(stats.dealsSuccess > 0) dealResultText += `${toPersianDigits(stats.dealsSuccess)} بار موفق بوده‌اند`;
                if(stats.dealsShelem > 0) dealResultText += ` (<span class="special-event success">${toPersianDigits(stats.dealsShelem)} بار شلم کرده‌اند</span>)`;
                if(stats.dealsFail > 0) {
                    if(dealResultText) dealResultText += ' و ';
                    dealResultText += `${toPersianDigits(stats.dealsFail)} بار منفی خورده‌اند`;
                }
                if(stats.dealsYasa > 0) dealResultText += ` (<span class="special-event fail">${toPersianDigits(stats.dealsYasa)} بار یاسا شده‌اند</span>)`;
                
                const allDealerCommits = Object.keys(stats.dealerCommitments).map(Number);

                const dTotal = allDealerCommits.reduce((acc, c) => acc + c * (stats.dealerCommitments[c].s + stats.dealerCommitments[c].f), 0);
                const nf = (v) => toPersianDigits(v);
                const dRate = Math.round((stats.dealsSuccess / stats.deals) * 100);
                dealerCard = `
                    <div class="stat-card">
                        <h4>${stats.name} ${renderBadges(dealerBadges, 'dealer')}</h4>
                        <div class="stat-tiles">
                            ${statTile('بار پاسور', nf(stats.deals))}
                            ${statTile('میانگین تعهد حاکم', nf(round5(dTotal / stats.deals)))}
                            ${statTile('بیشترین تعهد', nf(Math.max(...allDealerCommits)))}
                            ${statTile('کمترین تعهد', nf(Math.min(...allDealerCommits)))}
                        </div>
                        <div class="success-bar" title="موفق / ناموفق"><div style="width:${dRate}%"></div></div>
                        <div class="stat-chips">
                            ${stats.dealsSuccess ? statChip(nf(stats.dealsSuccess) + ' بار حاکم موفق', 'ok') : ''}
                            ${stats.dealsFail ? statChip(nf(stats.dealsFail) + ' بار حاکم منفی', 'bad') : ''}
                            ${stats.dealsShelem ? statChip(nf(stats.dealsShelem) + ' شلم', 'ok') : ''}
                            ${stats.dealsYasa ? statChip(nf(stats.dealsYasa) + ' یاسا', 'bad') : ''}
                        </div>
                         <div class="individual-stats-grid">
                            <div class="chart-wrapper"><canvas id="dealer-commit-chart-${pKey}"></canvas></div>
                            <div class="chart-wrapper"><canvas id="dealer-suit-chart-${pKey}"></canvas></div>
                        </div>
                    </div>
                `;
            }
            dealerStatsContainer.innerHTML += dealerCard;
        });

        // Render individual charts after they are in the DOM
        Object.keys(game.players).forEach(pKey => {
            const stats = playerStats[pKey];
            if (stats.hakemCount > 0) {
                const commitLabels = Object.keys(stats.commitments).sort((a,b) => a-b).map(c => toPersianDigits(c));
                const commitSuccess = Object.keys(stats.commitments).sort((a,b) => a-b).map(c => stats.commitments[c].s);
                const commitFail = Object.keys(stats.commitments).sort((a,b) => a-b).map(c => stats.commitments[c].f);
                createStackedBarChart(`hakem-commit-chart-${pKey}`, `تعهدها - ${stats.name}`, commitLabels, commitSuccess, commitFail);

                const suitOrder = ['hokm', 'nars'];
                const suitLabels = suitOrder.map(s => getHokmLabel(s));
                const suitSuccess = suitOrder.map(s => stats.suits[s].s);
                const suitFail = suitOrder.map(s => stats.suits[s].f);
                if ((suitSuccess.concat(suitFail)).some(Boolean)) createStackedBarChart(`hakem-suit-chart-${pKey}`, `حکم / نرس - ${stats.name}`, suitLabels, suitSuccess, suitFail);
            }
            if (stats.deals > 0) {
                const commitLabels = Object.keys(stats.dealerCommitments).sort((a,b) => a-b).map(c => toPersianDigits(c));
                const commitSuccess = Object.keys(stats.dealerCommitments).sort((a,b) => a-b).map(c => stats.dealerCommitments[c].s);
                const commitFail = Object.keys(stats.dealerCommitments).sort((a,b) => a-b).map(c => stats.dealerCommitments[c].f);
                createStackedBarChart(`dealer-commit-chart-${pKey}`, `تعهدها در زمان پاسوری - ${stats.name}`, commitLabels, commitSuccess, commitFail);

                const suitOrder = ['hokm', 'nars'];
                const suitLabels = suitOrder.map(s => getHokmLabel(s));
                const suitSuccess = suitOrder.map(s => stats.dealerSuits[s].s);
                const suitFail = suitOrder.map(s => stats.dealerSuits[s].f);
                if ((suitSuccess.concat(suitFail)).some(Boolean)) createStackedBarChart(`dealer-suit-chart-${pKey}`, `حکم / نرس در زمان پاسوری - ${stats.name}`, suitLabels, suitSuccess, suitFail);
            }
        });
        document.querySelectorAll('.individual-stats-grid .chart-wrapper canvas').forEach(cv => {
            if (!chartInstances[cv.id]) cv.closest('.chart-wrapper').hidden = true;
        });
    };

    // --- MODAL CONTENT & LOGIC ---
    const showAdminGamesModal = (rows) => {
        viewGames = rows.filter(r => r.data).map(r => ({ ...r.data, id: `v:${r.owner}:${r.game_id}`, _readOnly: true, _owner: r.owner }));
        const byOwner = {};
        viewGames.forEach(g => (byOwner[g._owner] = byOwner[g._owner] || []).push(g));
        const total = (g, t) => g.hands.reduce((a, h) => a + h.scores[t], 0);
        const owners = Object.keys(byOwner).sort();
        const html = `
            <div class="modal-header"><h2>همهٔ بازی‌ها (مدیر)</h2><button class="modal-close-btn">&times;</button></div>
            <div class="admin-games">
                ${owners.length ? owners.map(o => `
                    <h4>${o} <small>(${toPersianDigits(byOwner[o].length)})</small></h4>
                    ${byOwner[o].map(g => `
                        <button class="grid-btn admin-game-btn" data-vid="${g.id}">
                            <strong>${g.name}</strong>
                            <span>${teamLabel(g, 'team1')} <b>${toPersianDigits(total(g, 'team1'))}</b> — <b>${toPersianDigits(total(g, 'team2'))}</b> ${teamLabel(g, 'team2')}</span>
                            <small>${getRelativeTimeWithDay(g.lastActivity || g.createdAt)}${g.isFinished ? ' · تمام‌شده' : ''}</small>
                        </button>`).join('')}
                `).join('') : '<p class="placeholder">هنوز بازی‌ای روی سرور ثبت نشده است.</p>'}
            </div>`;
        openModal(html, () => {
            document.querySelectorAll('.admin-game-btn').forEach(btn => btn.addEventListener('click', () => {
                closeModal();
                navigateTo('game-page', { gameId: btn.dataset.vid });
            }));
        });
    };

    const showNewGameModal = (step = 1, gameData = {}) => {
        let html = '';
        switch (step) {
            case 1:
                html = `
                    <div class="modal-header">
                        <h2>بازی جدید</h2>
                        <button class="modal-close-btn">&times;</button>
                    </div>
                    <div class="form-group">
                        <label for="game-name">نام بازی (اختیاری)</label>
                        <input type="text" id="game-name" class="form-control" placeholder="مثلا بازی شب یلدا خانه پدربزرگ" value="${gameData.name || ''}">
                    </div>
                    <div class="form-group">
                        <label for="game-desc">توضیحات بازی (اختیاری)</label>
                        <textarea id="game-desc" class="form-control" placeholder="مثلا تیم بازنده باید برای همه بستنی بخرد">${gameData.description || ''}</textarea>
                    </div>
                    <div class="form-group">
                        <label>هدف (امتیاز نهایی)</label>
                        <div class="button-grid full-width-4">
                            <button class="grid-btn" data-score="330">۳۳۰</button>
                            <button class="grid-btn" data-score="660">۶۶۰</button>
                            <button class="grid-btn" data-score="1165">۱۱۶۵</button>
                            <button class="grid-btn" data-score="custom">عدد دلخواه</button>
                        </div>
                        <div id="custom-score-wrapper" style="margin-top: 1rem;"></div>
                    </div>
                    <button id="next-step-1" class="btn btn-primary btn-full">ادامه</button>
                `;
                openModal(html, () => {
                    let selectedScore = gameData.targetScore || 1165;
                    const customScoreWrapper = document.getElementById('custom-score-wrapper');
                    
                    const initialSelected = document.querySelector(`.button-grid .grid-btn[data-score="${selectedScore}"]`) || document.querySelector('.button-grid .grid-btn[data-score="1165"]');
                    initialSelected.classList.add('selected');

                    document.querySelectorAll('.button-grid .grid-btn').forEach(btn => {
                        btn.addEventListener('click', () => {
                            document.querySelector('.button-grid .grid-btn.selected')?.classList.remove('selected');
                            btn.classList.add('selected');
                            
                            if (btn.dataset.score === 'custom') {
                                if (!document.getElementById('custom-score-input')) {
                                    customScoreWrapper.innerHTML = `<input type="number" id="custom-score-input" class="form-control" value="${selectedScore}">`;
                                    document.getElementById('custom-score-input').focus();
                                }
                            } else {
                                selectedScore = parseInt(btn.dataset.score);
                                customScoreWrapper.innerHTML = '';
                            }
                        });
                    });
                    document.getElementById('next-step-1').addEventListener('click', () => {
                        const customInput = document.getElementById('custom-score-input');
                        if (customInput) selectedScore = parseInt(customInput.value) || selectedScore;
                        
                        const newGameData = {
                            ...gameData,
                            name: document.getElementById('game-name').value.trim(),
                            description: document.getElementById('game-desc').value.trim(),
                            targetScore: selectedScore
                        };
                        showNewGameModal(2, newGameData);
                    });
                });
                break;
            
            case 2:
                const players = gameData.players || { p1: '', p2: '', p3: '', p4: '' };
                html = `
                    <div class="modal-header">
                        <h2>انتخاب بازیکنان</h2>
                        <button class="modal-back-btn">&larr;</button>
                    </div>
                    <div class="player-setup-grid">
                        <button class="player-btn ${players.p1 ? 'filled' : ''}" data-player="p1">${toPersianName(players.p1) || 'بازیکن ۱'}</button>
                        <button class="player-btn ${players.p2 ? 'filled' : ''}" data-player="p2">${toPersianName(players.p2) || 'بازیکن ۲'}</button>
                        <button class="player-btn ${players.p3 ? 'filled' : ''}" data-player="p3">${toPersianName(players.p3) || 'بازیکن ۳'}</button>
                        <button class="player-btn ${players.p4 ? 'filled' : ''}" data-player="p4">${toPersianName(players.p4) || 'بازیکن ۴'}</button>
                        <div class="table-center">
                            <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>
                        </div>
                    </div>
                    <div id="player-name-error" class="error-message"></div>
                    <button id="next-step-2" class="btn btn-primary btn-full" disabled>ادامه</button>
                `;
                openModal(html, () => {
                    const checkAllPlayersEntered = () => {
                        const allEntered = Object.values(players).every(p => p && p.trim() !== '');
                        document.getElementById('next-step-2').disabled = !allEntered;
                    };
                    
                    document.querySelectorAll('.player-btn').forEach(btn => {
                        btn.addEventListener('click', (e) => {
                            const playerKey = e.target.dataset.player;
                            showPlayerNameModal(players[playerKey], (newName) => {
                                const updatedPlayers = { ...players, [playerKey]: newName };
                                const newGameData = { ...gameData, players: updatedPlayers };
                                showNewGameModal(2, newGameData);
                            });
                        });
                    });

                    document.querySelector('.modal-back-btn').addEventListener('click', () => {
                        showNewGameModal(1, { ...gameData, players });
                    });

                    document.getElementById('next-step-2').addEventListener('click', () => {
                        const playerNames = Object.values(players);
                        const uniqueNames = new Set(playerNames.map(p => p.trim()));
                        if (uniqueNames.size !== 4) {
                            document.getElementById('player-name-error').textContent = 'نام بازیکنان باید متفاوت باشد.';
                            return;
                        }
                        playerNames.forEach(addRecentPlayer);
                        showNewGameModal(3, { ...gameData, players });
                    });

                    checkAllPlayersEntered();
                });
                break;

            case 3:
                html = `
                    <div class="modal-header">
                        <h2>انتخاب اولین پاسور</h2>
                        <button class="modal-back-btn">&larr;</button>
                    </div>
                    <p>چه کسی اول از همه دست می‌دهد؟</p>
                    <div class="button-grid full-width-4">
                        ${Object.keys(gameData.players).map(pKey => `
                            <button class="grid-btn" data-player="${pKey}">${toPersianName(gameData.players[pKey])}</button>
                        `).join('')}
                    </div>
                `;
                openModal(html, () => {
                    document.querySelectorAll('.button-grid .grid-btn').forEach(btn => {
                        btn.addEventListener('click', () => {
                            const firstDealer = btn.dataset.player;
                            const finalGameData = {
                                ...gameData,
                                firstDealer,
                                id: generateUUID(),
                                createdAt: Date.now(),
                                lastActivity: Date.now(),
                                hands: [],
                                currentHand: null,
                                isFinished: false,
                                badges: {
                                    teams: { team1: [], team2: [] },
                                    hakems: { p1: [], p2: [], p3: [], p4: [] },
                                    dealers: { p1: [], p2: [], p3: [], p4: [] }
                                }
                            };
                            if (!finalGameData.name) {
                                let now = moment();
                                let day = now.format('dddd');
                                let hour = now.hour();
                                let timeOfDay = (hour >= 0 && hour < 5) ? "بامداد" : (hour < 12) ? "صبح" : (hour < 16) ? "ظهر" : (hour < 20) ? "عصر" : "شب";
                                finalGameData.name = `بازی ${day} ${timeOfDay}`;
                            }
                            state.games.push(finalGameData);
                            db.save();
                            closeModal();
                            navigateTo('game-page', { gameId: finalGameData.id });
                        });
                    });
                    document.querySelector('.modal-back-btn').addEventListener('click', () => {
                        showNewGameModal(2, gameData);
                    });
                });
                break;
        }
    };
    
    const showPlayerNameModal = (currentName, callback) => {
        const modalHtml = `
            <div class="modal-header">
                <h2>نام بازیکن</h2>
                <button class="modal-close-btn">&times;</button>
            </div>
            <div class="form-group">
                <input type="text" id="player-name-input" class="form-control" value="${currentName || ''}" placeholder="نام بازیکن را وارد کنید">
            </div>
            <div class="recent-players-list">
                ${state.recentPlayers.map(p => `<button class="grid-btn recent-player-btn">${toPersianName(p)}</button>`).join('')}
            </div>
            <button id="confirm-player-name" class="btn btn-primary btn-full">تایید</button>
        `;
        openModal(modalHtml, () => {
            document.querySelectorAll('.recent-player-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    const newName = toPersianName(normalizeName(btn.textContent));
                    if (newName) callback(newName);
                });
            });

            document.getElementById('confirm-player-name').addEventListener('click', () => {
                const newName = toPersianName(normalizeName(document.getElementById('player-name-input').value));
                if (newName) callback(newName);
            });
        });
    };
    
    const showNewHandModal = (gameId, step, isEditing = false, handData = {}) => {
        const game = findGame(gameId);
        if (isEditing && Object.keys(handData).length === 0) {
            handData = { ...game.currentHand };
        }
        let html = '';

        switch(step) {
            case 'hakem':
                html = `
                    <div class="modal-header">
                        <h2>${isEditing ? 'اصلاح دست' : 'دست جدید'}: انتخاب حاکم</h2>
                        <button class="modal-close-btn">&times;</button>
                    </div>
                    <div class="button-grid full-width-4">
                        ${Object.keys(game.players).map(pKey => `
                            <button class="grid-btn ${handData.hakem === pKey ? 'selected' : ''}" data-player="${pKey}">${toPersianName(game.players[pKey])}</button>
                        `).join('')}
                    </div>
                `;
                openModal(html, () => {
                    document.querySelectorAll('.button-grid .grid-btn').forEach(btn => {
                        btn.addEventListener('click', (e) => {
                            handData.hakem = e.currentTarget.dataset.player;
                            showNewHandModal(gameId, 'commitment', isEditing, handData);
                        });
                    });
                });
                break;

            case 'commitment':
                const commitments = [105, 110, 115, 120, 125, 130, 135, 140, 145, 150, 155, 160, 330, 660];
                html = `
                    <div class="modal-header">
                        <h2>انتخاب تعهد</h2>
                        <button class="modal-back-btn">&larr;</button>
                    </div>
                    <div class="button-grid commitment-grid">
                        ${commitments.map(c => `
                            <button class="grid-btn ${c > 165 ? 'span-2' : ''} ${handData.commitment === c ? 'selected' : ''}" data-commitment="${c}">
                                ${c === 330 ? 'شلم (۳۳۰)' : c === 660 ? 'سرشلم (۶۶۰)' : toPersianDigits(c)}
                            </button>
                        `).join('')}
                    </div>
                `;
                openModal(html, () => {
                     document.querySelectorAll('.button-grid .grid-btn').forEach(btn => {
                        btn.addEventListener('click', (e) => {
                            handData.commitment = parseInt(e.currentTarget.dataset.commitment);
                            game.currentHand = handData;
                            game.lastActivity = Date.now();
                            db.save();
                            showRegisterScoreModal(gameId, true);
                        });
                    });
                    document.querySelector('.modal-back-btn').addEventListener('click', () => {
                        showNewHandModal(gameId, 'hakem', isEditing, handData);
                    });
                });
                break;

            case 'suit':
                const suits = ['hokm', 'nars'];
                html = `
                    <div class="modal-header">
                        <h2>انتخاب حکم</h2>
                        <button class="modal-back-btn">&larr;</button>
                    </div>
                    <div class="button-grid suit-selection full-width-2">
                        ${suits.map(s => `
                            <button class="grid-btn ${handData.suit === s ? 'selected' : ''}" data-suit="${s}">${getHokmLabel(s)}</button>
                        `).join('')}
                    </div>
                `;
                openModal(html, () => {
                    document.querySelectorAll('.button-grid .grid-btn').forEach(btn => {
                        btn.addEventListener('click', (e) => {
                            handData.suit = e.currentTarget.dataset.suit;
                            game.currentHand = handData;
                            game.lastActivity = Date.now();
                            db.save();
                            closeModal();
                            renderGamePage(gameId);
                        });
                    });
                    document.querySelector('.modal-back-btn').addEventListener('click', () => {
                        showNewHandModal(gameId, 'commitment', isEditing, handData);
                    });
                });
                break;
        }
    };

    const showRegisterScoreModal = (gameId, fromFlow = false) => {
        const game = findGame(gameId);
        const hand = game.currentHand;
        const nonHakemTeam = getOppositeTeam(game, hand.hakem);
        const nonHakemPlayers = getTeamPlayers(game, nonHakemTeam).map(p => toPersianName(game.players[p]));
        const failAt = 165 - hand.commitment + 5;
        const commitLabel = hand.commitment === 330 ? 'شلم' : hand.commitment === 660 ? 'سرشلم' : toPersianDigits(hand.commitment);

        let buttons = '';
        for (let i = 0; i <= 160; i += 5) {
            buttons += `<button class="grid-btn" data-score="${i}">${toPersianDigits(i)}</button>`;
        }
        const suitChips = ['hokm', 'nars'].map(su =>
            `<button class="suit-chip ${getHokmKind(hand.suit) === su ? 'selected' : ''}" data-suit="${su}">${getHokmLabel(su)}</button>`).join('');

        const html = `
            <div class="modal-header">
                <h2>امتیاز حریف</h2>
                ${fromFlow ? '<button class="modal-back-btn">&larr;</button>' : '<button class="modal-close-btn">&times;</button>'}
            </div>
            <p class="modal-sub">حاکم: <strong>${toPersianName(game.players[hand.hakem])}</strong> · تعهد: <strong>${commitLabel}</strong></p>
            ${hand.commitment <= 165 ? `<p class="fail-threshold">اگر حریف ${toPersianDigits(failAt)} یا بیشتر بگیرد، حاکم منفی می‌خورد</p>` : ''}
            ${isLocked(game, nonHakemTeam) ? `<p class="fail-threshold" style="color:var(--primary-color)">🔒 تیم حریف بالای ${toPersianDigits(lockThreshold(game))} است؛ امتیازش فقط وقتی حساب می‌شود که حاکم منفی بخورد.</p>` : ''}
            <p class="modal-sub">حکم یا نرس (الزامی)</p>
            <div class="suit-chips">${suitChips}</div>
            <p class="fail-threshold" id="suit-required-msg" hidden>ابتدا «حکم» یا «نرس» را انتخاب کنید.</p>
            <p class="modal-sub" style="margin-bottom:.5rem">تیم ${nonHakemPlayers.join(' و ')} چند امتیاز گرفتند؟</p>
            <div class="button-grid full-width-3 score-grid" style="max-height: 260px; overflow-y: auto;">
                ${buttons}
            </div>
        `;

        openModal(html, () => {
            document.querySelectorAll('.suit-chip').forEach(chip => {
                chip.addEventListener('click', () => {
                    const already = chip.classList.contains('selected');
                    document.querySelectorAll('.suit-chip').forEach(c => c.classList.remove('selected'));
                    if (already) { delete hand.suit; } else { chip.classList.add('selected'); hand.suit = chip.dataset.suit; }
                    document.getElementById('suit-required-msg').hidden = true;
                    db.save();
                });
            });
            document.querySelectorAll('.score-grid .grid-btn').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    if (!hand.suit) { document.getElementById('suit-required-msg').hidden = false; return; }
                    const nonHakemScore = parseInt(e.currentTarget.dataset.score);
                    closeModal();
                    calculateAndRecordScores(gameId, nonHakemScore);
                });
            });
            const back = document.querySelector('.modal-back-btn');
            if (back) back.addEventListener('click', () => showNewHandModal(gameId, 'commitment', true, { ...hand }));
        });
    };
    
    const showEditHandModal = (gameId, handIndex) => {
        const game = findGame(gameId);
        const hand = game.hands[handIndex];
        const nonHakemTeam = getOppositeTeam(game, hand.hakem);
        const nonHakemPlayers = getTeamPlayers(game, nonHakemTeam).map(p => toPersianName(game.players[p]));
        
        let buttons = '';
        for (let i = 0; i <= 160; i += 5) {
            buttons += `<button class="grid-btn" data-score="${i}">${toPersianDigits(i)}</button>`;
        }

        const html = `
            <div class="modal-header">
                <h2>ویرایش امتیاز دست ${toPersianDigits(handIndex + 1)}</h2>
                <button class="modal-close-btn">&times;</button>
            </div>
            <p>امتیاز جدید تیم ${nonHakemPlayers.join(' و ')} را وارد کنید:</p>
            <div class="button-grid full-width-3" style="max-height: 300px; overflow-y: auto;">
                ${buttons}
            </div>
        `;

        openModal(html, () => {
            document.querySelectorAll('.button-grid .grid-btn').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    const score = parseInt(e.currentTarget.dataset.score);
                    const hakemTeam = getTeam(game, hand.hakem);
                    const scores = calculateHandScores(hand.commitment, score, isLocked(game, getOppositeTeam(game, hand.hakem), handIndex));
                    game.hands[handIndex].lockedZero = scores.lockedZero;
                    
                    game.hands[handIndex].scores = {
                        team1: hakemTeam === 'team1' ? scores.hakem : scores.nonHakem,
                        team2: hakemTeam === 'team2' ? scores.hakem : scores.nonHakem,
                    };
                    game.hands[handIndex].nonHakemScore = score;
                    game.hands[handIndex].hakemScore = 165 - score;

                    // Recalculate all badges from scratch
                    let tempGame = { ...game, hands: game.hands.slice(0, handIndex + 1) };
                    tempGame.badges = { teams: { team1: [], team2: [] }, hakems: { p1: [], p2: [], p3: [], p4: [] }, dealers: { p1: [], p2: [], p3: [], p4: [] } };
                    
                    for(let i=0; i< tempGame.hands.length; i++){
                        const {newBadges} = calculateAllBadges(tempGame, i);
                        tempGame.badges = newBadges;
                    }
                    game.badges = tempGame.badges;
                    const fin2 = checkFinished(game);
                    game.isFinished = fin2.finished; game.finishReason = fin2.reason;


                    game.lastActivity = Date.now();
                    db.save();
                    closeModal();
                    renderHistoryPage(gameId);
                    renderGamePage(gameId); // To update main scores
                });
            });
        });
    };
    
    // --- GAME LOGIC ---
    // Team total above this (scaled from 1000 for the 1165 target) is "locked":
    // as the non-hakem team it can only gain points if the opponent hakem fails (manfi).
    const lockThreshold = (game) => Math.floor((1000 * game.targetScore / 1165) / 5) * 5;
    const teamTotalBefore = (game, team, upTo) => game.hands.slice(0, upTo).reduce((acc, h) => acc + h.scores[team], 0);
    const isLocked = (game, team, upTo = game.hands.length) => teamTotalBefore(game, team, upTo) > lockThreshold(game);

    const calculateHandScores = (commitment, nonHakemScore, nonHakemLocked = false) => {
        const hakemScore = 165 - nonHakemScore;
        let finalHakemScore = 0;
        let finalNonHakemScore = nonHakemScore;
        let lockedZero = false;

        if (commitment === 330 && hakemScore === 165) { // Shelem
            finalHakemScore = 330;
            finalNonHakemScore = 0;
        } else if (commitment === 660 && hakemScore === 165) { // SarShelem
            finalHakemScore = 660;
            finalNonHakemScore = 0;
        } else if (hakemScore === 165) { // Unannounced Shelem
            finalHakemScore = commitment * 2;
            finalNonHakemScore = 0;
        } else if (hakemScore >= commitment) { // Successful bid
            finalHakemScore = hakemScore;
            if (nonHakemLocked && nonHakemScore > 0) { finalNonHakemScore = 0; lockedZero = true; }
        } else { // Failed bid (manfi)
            if (hakemScore < 85 && commitment < 165) { // Yasa
                finalHakemScore = -2 * commitment;
            } else {
                finalHakemScore = -commitment;
            }
        }
        return { hakem: finalHakemScore, nonHakem: finalNonHakemScore, lockedZero };
    };

    // Game ends when a team reaches the target OR the gap between the two teams is >= the target (saghf).
    const checkFinished = (game) => {
        const t1 = game.hands.reduce((a, h) => a + h.scores.team1, 0);
        const t2 = game.hands.reduce((a, h) => a + h.scores.team2, 0);
        const reached = t1 >= game.targetScore || t2 >= game.targetScore;
        const gap = Math.abs(t1 - t2) >= game.targetScore;
        return { finished: reached || gap, reason: reached ? 'target' : gap ? 'gap' : null, winner: t1 === t2 ? null : (t1 > t2 ? 'team1' : 'team2') };
    };

    // Games closed by the old "half of target" gap rule are re-opened if they don't meet the current rule.
    const reopenStaleFinished = (games) => {
        let changed = false;
        games.forEach(g => {
            if (g.isFinished && g.finishReason === 'gap' && !checkFinished(g).finished) { g.isFinished = false; delete g.finishReason; changed = true; }
        });
        return changed;
    };

    const calculateAndRecordScores = (gameId, nonHakemScore) => {
        const game = findGame(gameId);
        const currentHand = game.currentHand;
        const hakemTeam = getTeam(game, currentHand.hakem);
        const nonHakemTeam = getOppositeTeam(game, currentHand.hakem);

        const scores = calculateHandScores(currentHand.commitment, nonHakemScore, isLocked(game, nonHakemTeam));

        const handResult = {
            ...currentHand,
            lockedZero: scores.lockedZero,
            hakemScore: 165 - nonHakemScore,
            nonHakemScore: nonHakemScore,
            scores: { team1: 0, team2: 0 }
        };
        handResult.scores[hakemTeam] = scores.hakem;
        handResult.scores[nonHakemTeam] = scores.nonHakem;
        
        ensureBadgesCurrent(game); // covers games pulled from the cloud that missed the startup refresh
        backfillDealers(game);
        handResult.dealer = getNextDealer(game);
        const { newBadges, changes } = calculateAllBadges(game, game.hands.length, handResult);
        game.badges = newBadges;
        handResult.badgeChanges = changes;

        game.hands.push(handResult);
        delete game.nextDealer;
        game.currentHand = null;
        game.lastActivity = Date.now();
        
        let winnerShown = false;
        const fin = checkFinished(game);
        if (fin.finished) {
            game.isFinished = true;
            game.finishReason = fin.reason;
            if (fin.winner) {
                const winnerPlayers = [teamLabel(game, fin.winner)];
                winnerShown = true;
                showWinnerModal(winnerPlayers, fin.reason, () => { if (changes.length > 0) showBadgeChangesModal(changes); });
            }
        }

        db.save();
        renderGamePage(gameId);
        
        if (changes.length > 0 && !winnerShown) {
            showBadgeChangesModal(changes);
        }
    };
    
    const showWinnerModal = (winnerPlayers, reason, onDone) => {
        const html = `
            <div class="modal-header">
                <h2>پایان بازی!</h2>
            </div>
            <div class="winner-modal-content">
                <p style="font-size: 3rem;">🎉</p>
                <h2>تبریک به تیم برنده!</h2>
                ${reason === 'gap' ? '<p style="color:var(--text-muted);font-size:.85rem">اختلاف امتیاز به سقف بازی رسید</p>' : ''}
                <p class="team-names">${winnerPlayers.join(' و ')}</p>
                <button id="close-winner-modal" class="btn btn-primary btn-full">بستن</button>
            </div>
        `;
        openModal(html, () => {
            document.getElementById('close-winner-modal').addEventListener('click', () => { closeModal(); if (onDone) onDone(); });
        });
    };

    const addRecentPlayer = (name) => {
        if (!name) return;
        const index = state.recentPlayers.indexOf(name);
        if (index > -1) {
            state.recentPlayers.splice(index, 1);
        }
        state.recentPlayers.unshift(name);
        if (state.recentPlayers.length > 20) {
            state.recentPlayers.pop();
        }
        db.save();
    };

    // --- UTILITY FUNCTIONS ---
    const getTeam = (game, playerKey) => (playerKey === 'p1' || playerKey === 'p3') ? 'team1' : 'team2';
    const getOppositeTeam = (game, playerKey) => (getTeam(game, playerKey) === 'team1') ? 'team2' : 'team1';
    const getTeamPlayers = (game, team) => team === 'team1' ? ['p1', 'p3'] : ['p2', 'p4'];
    // A hand's trump is now just 'hokm' or 'nars'. Old games stored a specific suit: that counts as 'hokm'.
    const getHokmKind = (suit) => suit === 'nars' ? 'nars' : (suit ? 'hokm' : null);
    const getHokmLabel = (suit) => suit === 'nars' ? 'نرس' : (suit === 'hokm' || !suit ? 'حکم' : `حکم ${getSuitSymbol(suit)}`);
    const getSuitSymbol = (suit) => ({ spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' })[suit] || '';
    const showChangeDealerModal = (gameId) => {
        const game = findGame(gameId);
        if (!game || game._readOnly) return;
        const current = getNextDealer(game);
        openModal(`
            <div class="modal-header"><h2>تغییر پاسور</h2><button class="modal-close-btn">&times;</button></div>
            <p class="modal-sub">چه کسی دست بعدی را پخش کند؟</p>
            <div class="button-grid">
                ${Object.keys(game.players).map(pKey => `<button class="grid-btn ${pKey === current ? 'selected' : ''}" data-player="${pKey}">${toPersianName(game.players[pKey])}</button>`).join('')}
            </div>
        `, () => {
            modalContent.querySelectorAll('.grid-btn[data-player]').forEach(btn => {
                btn.addEventListener('click', () => {
                    backfillDealers(game);
                    if (game.hands.length === 0) { game.firstDealer = btn.dataset.player; delete game.nextDealer; } else game.nextDealer = btn.dataset.player;
                    rebuildBadges(game, false);
                    game.lastActivity = Date.now();
                    db.save();
                    closeModal();
                    renderGamePage(gameId);
                });
            });
        });
    };

    const showDeleteHandModal = (gameId, handIndex) => {
        const game = findGame(gameId);
        if (!game || game._readOnly || !game.hands[handIndex]) return;
        openModal(`
            <div class="modal-header"><h2>تایید حذف دست</h2></div>
            <p>آیا از حذف دست ${toPersianDigits(handIndex + 1)} مطمئن هستید؟ امتیازها و نشان‌ها دوباره محاسبه می‌شوند.</p>
            <div class="summary-buttons">
                <button id="confirm-delete-hand-btn" class="btn btn-danger">بله، حذف کن</button>
                <button id="cancel-delete-hand-btn" class="btn btn-secondary">انصراف</button>
            </div>
        `, () => {
            document.getElementById('cancel-delete-hand-btn').addEventListener('click', closeModal);
            document.getElementById('confirm-delete-hand-btn').addEventListener('click', () => {
                backfillDealers(game);
                const [removed] = game.hands.splice(handIndex, 1);
                if (handIndex === game.hands.length) game.nextDealer = removed.dealer; // last hand removed: same dealer deals again
                rebuildBadges(game, true);
                const fin = checkFinished(game);
                game.isFinished = fin.finished; game.finishReason = fin.reason;
                game.lastActivity = Date.now();
                db.save();
                closeModal();
                renderHistoryPage(gameId);
                renderGamePage(gameId);
            });
        });
    };

    // --- DEALER (stored per hand so deleting/fixing a hand never shifts the others) ---
    // Team label: custom team name if set, else the two player names
    const teamLabel = (game, team) => ((game.teamNames && game.teamNames[team]) || '').trim() ||
        getTeamPlayers(game, team).map(p => toPersianName(game.players[p])).join(' و ');

    const showEditTeamNamesModal = (gameId) => {
        const game = findGame(gameId);
        if (!game || game._readOnly) return;
        const val = (t) => ((game.teamNames && game.teamNames[t]) || '').replace(/"/g, '&quot;');
        const def = (t) => getTeamPlayers(game, t).map(p => toPersianName(game.players[p])).join(' و ');
        openModal(`
            <div class="modal-header"><h2>ویرایش نام تیم‌ها</h2><button class="modal-close-btn">&times;</button></div>
            <div class="form-group"><label>تیم اول</label><input type="text" id="team-name-1" class="form-control" value="${val('team1')}" placeholder="${def('team1')}"></div>
            <div class="form-group"><label>تیم دوم</label><input type="text" id="team-name-2" class="form-control" value="${val('team2')}" placeholder="${def('team2')}"></div>
            <p class="modal-sub">اگر خالی بگذارید، نام بازیکنان نمایش داده می‌شود.</p>
            <button id="save-team-names" class="btn btn-primary btn-full">ذخیره</button>
        `, () => {
            document.getElementById('save-team-names').addEventListener('click', () => {
                game.teamNames = {
                    team1: document.getElementById('team-name-1').value.trim().replace(/\s+/g, ' '),
                    team2: document.getElementById('team-name-2').value.trim().replace(/\s+/g, ' ')
                };
                game.lastActivity = Date.now();
                db.save();
                closeModal();
                renderGamePage(gameId);
            });
        });
    };

    const positionalDealer = (game, i) => { let d = game.firstDealer; for (let k = 0; k < (i % 4); k++) d = getNextPlayer(d); return d; };
    const getHandDealer = (game, hand, i) => (hand && hand.dealer) || positionalDealer(game, i);
    const getNextDealer = (game) => {
        if (game.nextDealer) return game.nextDealer;
        const n = (game.hands || []).length;
        if (n === 0) return game.firstDealer;
        return getNextPlayer(getHandDealer(game, game.hands[n - 1], n - 1));
    };
    const backfillDealers = (g) => { (g.hands || []).forEach((h, i) => { if (!h.dealer) h.dealer = positionalDealer(g, i); }); };

    const getNextPlayer = (playerKey) => {
        const order = ['p1', 'p2', 'p3', 'p4'];
        const index = order.indexOf(playerKey);
        return order[(index + 1) % 4];
    };
    
    // --- BADGE LOGIC ---
    // Replay every hand to rebuild a game's badges. rewriteHistory also regenerates each hand's badge-change text.
    const rebuildBadges = (g, rewriteHistory) => {
        let badges = { teams: { team1: [], team2: [] }, hakems: { p1: [], p2: [], p3: [], p4: [] }, dealers: { p1: [], p2: [], p3: [], p4: [] } };
        const histories = [];
        for (let k = 1; k <= (g.hands || []).length; k++) {
            const r = calculateAllBadges({ ...g, hands: g.hands.slice(0, k), badges }, k - 1);
            badges = r.newBadges;
            histories.push(r.changes);
        }
        if ((g.hands || []).length) g.badges = badges; else g.badges = { teams: { team1: [], team2: [] }, hakems: { p1: [], p2: [], p3: [], p4: [] }, dealers: { p1: [], p2: [], p3: [], p4: [] } };
        if (rewriteHistory) (g.hands || []).forEach((h, i) => { h.badgeChanges = histories[i]; });
    };

    // Silently bring a game saved before the current badge set up to date (no popup). Returns true if it ran.
    const ensureBadgesCurrent = (g) => {
        if (!g || g.badgesV === 3) return false;
        try {
            backfillDealers(g);
            rebuildBadges(g, false);
            g.badgesV = 3;
            return true;
        } catch (e) { console.error('Badge refresh failed', e); return false; }
    };

    const showBadgeChangesModal = (changes) => {
        const html = `
            <div id="badge-changes-modal" class="modal-header">
                <h2>تغییرات نشان‌ها</h2>
                <button class="modal-close-btn">&times;</button>
            </div>
            <ul class="badge-changes-list">
                ${changes.map(change => `<li>${change}</li>`).join('')}
            </ul>
        `;
        openModal(html);
    };

    const calculateAllBadges = (game, currentHandIndex, currentHandResult) => {
        const allHands = currentHandResult ? [...game.hands, currentHandResult] : [...game.hands];
        const oldBadges = JSON.parse(JSON.stringify(game.badges || { teams: { team1: [], team2: [] }, hakems: {p1:[],p2:[],p3:[],p4:[]}, dealers: {p1:[],p2:[],p3:[],p4:[]} }));
        const newBadges = JSON.parse(JSON.stringify(oldBadges));
    
        // --- Helper to manage adding/removing badges ---
        const updatePlayerBadges = (badgeHolder, playerKey, badgeId, condition) => {
            if (!badgeHolder[playerKey]) badgeHolder[playerKey] = [];
            const hasBadge = badgeHolder[playerKey].includes(badgeId);
            if (condition && !hasBadge) {
                badgeHolder[playerKey].push(badgeId);
            } else if (!condition && hasBadge) {
                badgeHolder[playerKey] = badgeHolder[playerKey].filter(b => b !== badgeId);
            }
        };
    
        // --- 1. HAKEM BADGES ---
        const hakemStats = {};
        Object.keys(game.players).forEach(pKey => {
            hakemStats[pKey] = {
                hakemHands: [], successfulHands: [], failedHands: [],
                totalShelemScore: 0, totalNegativeScore: 0, totalYasaScore: 0,
                commitments: [], suitCounts: { hokm: 0, nars: 0 },
                totalHakemScore: 0, totalOpponentScoreWhenHakem: 0,
            };
        });
    
        allHands.forEach(hand => {
            const hakemKey = hand.hakem;
            const stats = hakemStats[hakemKey];
            const hakemTeam = getTeam(game, hakemKey);
            const opponentTeam = getOppositeTeam(game, hakemKey);
            const hakemScore = hand.scores[hakemTeam];
    
            stats.hakemHands.push(hand);
            stats.commitments.push(hand.commitment);
            if (hand.suit) stats.suitCounts[getHokmKind(hand.suit)]++;
            stats.totalHakemScore += hakemScore;
            stats.totalOpponentScoreWhenHakem += hand.scores[opponentTeam];
    
            if (hand.hakemScore === 165) {
                stats.totalShelemScore += hakemScore;
            }
            if (hakemScore < 0) {
                stats.failedHands.push(hand);
                stats.totalNegativeScore += hakemScore;
                if (hand.hakemScore < 85 && hand.commitment < 165) { // Yasa
                    stats.totalYasaScore += hakemScore;
                }
            } else {
                stats.successfulHands.push(hand);
            }
        });
    
        // Remove temporary hakem badges before recalculation
        Object.keys(newBadges.hakems).forEach(pKey => {
            newBadges.hakems[pKey] = newBadges.hakems[pKey].filter(b => badgeData[b] && badgeData[b].permanent);
        });
    
        // Calculate winners for competitive temporary badges
        const findWinners = (statsObject, metric, compareFn = (a, b) => a > b) => {
            let bestValue = null;
            let winners = [];
            Object.keys(statsObject).forEach(pKey => {
                const value = metric(statsObject[pKey]);
                if (value === null || value === undefined || Number.isNaN(value)) return;
    
                if (bestValue === null || compareFn(value, bestValue)) {
                    bestValue = value;
                    winners = [pKey];
                } else if (value === bestValue) {
                    winners.push(pKey);
                }
            });
            return { winners, bestValue };
        };
        
        // Assign Hakem Badges
        Object.keys(game.players).forEach(pKey => {
            const stats = hakemStats[pKey];
            // Permanent
            if (stats.totalShelemScore > 0) updatePlayerBadges(newBadges.hakems, pKey, 'shelem_kar', true);
            if (stats.failedHands.length > 0) updatePlayerBadges(newBadges.hakems, pKey, 'manfi_khor', true);
            if (stats.totalYasaScore < 0) updatePlayerBadges(newBadges.hakems, pKey, 'yasa_khor', true);
    
            // Individual Temporary
            updatePlayerBadges(newBadges.hakems, pKey, 'daghigh_zan', stats.hakemHands.some(h => h.commitment <= 165 && h.hakemScore === h.commitment));
            let streak = 0, bestStreak = 0;
            stats.hakemHands.forEach(h => {
                if (h.scores[getTeam(game, pKey)] >= 0) { streak++; bestStreak = Math.max(bestStreak, streak); } else { streak = 0; }
            });
            updatePlayerBadges(newBadges.hakems, pKey, 'seh_taei', bestStreak >= 3);
            updatePlayerBadges(newBadges.hakems, pKey, 'bi_bakht', stats.hakemHands.length >= 3 && stats.failedHands.length === 0);
            updatePlayerBadges(newBadges.hakems, pKey, 'majara_joo', stats.hakemHands.some(h => h.commitment >= 140 && h.nonHakemScore >= 50));
            updatePlayerBadges(newBadges.hakems, pKey, 'ghomar_baz', stats.commitments.filter(c => c >= 145).length >= 2);
            updatePlayerBadges(newBadges.hakems, pKey, 'mohtat', stats.hakemHands.length >= 4 && stats.failedHands.length === 0 &&
                (stats.commitments.reduce((a, b) => a + b, 0) / stats.commitments.length) <= 125);
             if (stats.hakemHands.length >= 2) {
                updatePlayerBadges(newBadges.hakems, pKey, 'doshman_shad_kon', stats.totalHakemScore < stats.totalOpponentScoreWhenHakem);
            }
        });
        
        // Chal-kon (to the opposing team's players): hakem got <=30 and the opponents got 60+
        // Sefid (to the hakem): bid >=155, not a shelem, opponents scored something, hakem not manfi
        // Bad-nars (to the hakem): called nars and the opponents scored 60+
        const chalKon = {}, sefid = {}, badNars = {};
        allHands.forEach(h => {
            const hs = 165 - h.nonHakemScore;
            if (Number.isNaN(hs)) return;
            if (hs <= 30 && h.nonHakemScore >= 60) {
                getTeamPlayers(game, getOppositeTeam(game, h.hakem)).forEach(p => { chalKon[p] = true; });
            }
            if (hs !== 165 && h.commitment >= 155 && h.nonHakemScore > 0 && hs >= h.commitment) sefid[h.hakem] = true;
            if (h.suit === 'nars' && h.nonHakemScore >= 60) badNars[h.hakem] = true;
        });
        Object.keys(game.players).forEach(pKey => {
            updatePlayerBadges(newBadges.hakems, pKey, 'chal_kon', !!chalKon[pKey]);
            updatePlayerBadges(newBadges.hakems, pKey, 'sefid', !!sefid[pKey]);
            updatePlayerBadges(newBadges.hakems, pKey, 'bad_nars', !!badNars[pKey]);
        });

        // Competitive Temporary
        const shelemKarCount = Object.keys(game.players).filter(p => newBadges.hakems[p].includes('shelem_kar')).length;
        if (shelemKarCount > 1) {
            findWinners(hakemStats, s => s.totalShelemScore > 0 ? s.totalShelemScore : null).winners.forEach(p => updatePlayerBadges(newBadges.hakems, p, 'shelem_kar_azam', true));
        }

        const manfiKhorCount = Object.keys(game.players).filter(p => newBadges.hakems[p].includes('manfi_khor')).length;
        if (manfiKhorCount > 1) {
            findWinners(hakemStats, s => s.totalNegativeScore < 0 ? s.totalNegativeScore : null, (a, b) => a < b).winners.forEach(p => updatePlayerBadges(newBadges.hakems, p, 'manfi_khor_azam', true));
        }

        const yasaKhorCount = Object.keys(game.players).filter(p => newBadges.hakems[p].includes('yasa_khor')).length;
        if (yasaKhorCount > 1) {
            findWinners(hakemStats, s => s.totalYasaScore < 0 ? s.totalYasaScore : null, (a, b) => a < b).winners.forEach(p => updatePlayerBadges(newBadges.hakems, p, 'yasa_khor_azam', true));
        }

        const aghaBalatar = findWinners(hakemStats, s => {
            const successfulCommits = s.successfulHands.map(h => h.commitment);
            return successfulCommits.length > 0 ? Math.max(...successfulCommits) : null;
        });
        if (aghaBalatar.winners.length === 1 && aghaBalatar.bestValue > 130) {
            updatePlayerBadges(newBadges.hakems, aghaBalatar.winners[0], 'agha_balatar', true);
        }

        const gondeGooz = findWinners(hakemStats, s => {
            const failedCommits = s.failedHands.map(h => h.commitment);
            return failedCommits.length > 0 ? Math.max(...failedCommits) : null;
        });
        if (gondeGooz.winners.length === 1 && gondeGooz.bestValue > 135) {
            updatePlayerBadges(newBadges.hakems, gondeGooz.winners[0], 'gonde_gooz_azam', true);
        }
        
        const khoshshans = findWinners(hakemStats, s => s.successfulHands.length > 0 ? s.successfulHands.reduce((acc, h) => acc + h.hakemScore - h.commitment, 0) / s.successfulHands.length : null, (a, b) => a < b);
        if (khoshshans.bestValue !== null && khoshshans.bestValue < 10) {
            khoshshans.winners.forEach(p => updatePlayerBadges(newBadges.hakems, p, 'khoshshans_milimetri', true));
        }
        
        const mazadchi = findWinners(hakemStats, s => s.successfulHands.length > 0 ? s.successfulHands.reduce((acc, h) => acc + h.hakemScore - h.commitment, 0) / s.successfulHands.length : null);
        if (mazadchi.bestValue !== null && mazadchi.bestValue > 30) {
            mazadchi.winners.forEach(p => updatePlayerBadges(newBadges.hakems, p, 'mazad_chi', true));
        }

        const badshans = findWinners(hakemStats, s => s.failedHands.length > 0 ? s.failedHands.reduce((acc, h) => acc + Math.abs(h.hakemScore - h.commitment), 0) / s.failedHands.length : null, (a, b) => a < b);
        if (badshans.bestValue !== null && badshans.bestValue < 10) {
            badshans.winners.forEach(p => updatePlayerBadges(newBadges.hakems, p, 'badshans_milimetri', true));
        }
        
        findWinners(hakemStats, s => s.hakemHands.length >= 3 ? s.totalHakemScore : null).winners.forEach(p => updatePlayerBadges(newBadges.hakems, p, 'super_hakem', true));
        findWinners(hakemStats, s => s.hakemHands.length >= 3 && s.totalHakemScore < 0 ? s.totalHakemScore : null, (a,b) => a < b).winners.forEach(p => updatePlayerBadges(newBadges.hakems, p, 'super_manfi_khor', true));
    
        // Sultan badges
        ['hokm', 'nars'].forEach(suit => {
            const { winners, bestValue } = findWinners(hakemStats, s => s.suitCounts[suit]);
            if (bestValue >= 3) {
                if (winners.length === 1) {
                    updatePlayerBadges(newBadges.hakems, winners[0], `soltan_${suit}`, true);
                } else if (winners.length > 1) {
                    winners.forEach(p => updatePlayerBadges(newBadges.hakems, p, `nim_soltan_${suit}`, true));
                }
            }
        });
    
    
        // --- 2. DEALER BADGES ---
        const dealerStats = {};
        Object.keys(game.players).forEach(pKey => { dealerStats[pKey] = { scoreDiff: 0, dealCount: 0, lostCount: 0 }; });
    
        allHands.forEach((hand, index) => {
            const dealerKey = getHandDealer(game, hand, index);
            const dealerTeam = getTeam(game, dealerKey);
            const opponentTeam = getOppositeTeam(game, dealerKey);
            dealerStats[dealerKey].scoreDiff += (hand.scores[dealerTeam] - hand.scores[opponentTeam]);
            dealerStats[dealerKey].dealCount++;
            if (hand.scores[dealerTeam] < hand.scores[opponentTeam]) dealerStats[dealerKey].lostCount++;
        });
    
        Object.keys(newBadges.dealers).forEach(pKey => { newBadges.dealers[pKey] = []; });
        
        const dastTala = findWinners(dealerStats, s => s.dealCount >= 3 && s.scoreDiff > 0 ? s.scoreDiff : null);
        if (dastTala.winners.length === 1) {
            updatePlayerBadges(newBadges.dealers, dastTala.winners[0], 'dast_tala', true);
        }

        Object.keys(dealerStats).forEach(pKey => {
            const ds = dealerStats[pKey];
            updatePlayerBadges(newBadges.dealers, pKey, 'kabous_dealer', ds.dealCount >= 3 && ds.lostCount === ds.dealCount);
        });

        const dastSiah = findWinners(dealerStats, s => s.dealCount >= 3 && s.scoreDiff < 0 ? s.scoreDiff : null, (a,b) => a < b);
        if (dastSiah.winners.length === 1) {
            updatePlayerBadges(newBadges.dealers, dastSiah.winners[0], 'dast_siah', true);
        }
    
    
        // --- 3. TEAM BADGES ---
        let team1Score = 0, team2Score = 0;
        allHands.forEach(h => { team1Score += h.scores.team1; team2Score += h.scores.team2; });
        
        const wasBehindT1 = oldBadges.teams.team1?.includes('be_khodet_bia') || oldBadges.teams.team1?.includes('shoma_mitoonid');
        const wasBehindT2 = oldBadges.teams.team2?.includes('be_khodet_bia') || oldBadges.teams.team2?.includes('shoma_mitoonid');
    
        // Remove temporary team badges before recalculation
        newBadges.teams.team1 = newBadges.teams.team1.filter(b => badgeData[b] && badgeData[b].permanent);
        newBadges.teams.team2 = newBadges.teams.team2.filter(b => badgeData[b] && badgeData[b].permanent);
    
        const diff = Math.abs(team1Score - team2Score);
        const threshold = 0.35 * game.targetScore;
    
        const brokenHakem = { team1: 0, team2: 0 };
        allHands.forEach(h => {
            const hakemTeam = getTeam(game, h.hakem);
            if (h.scores[hakemTeam] < 0) brokenHakem[getOppositeTeam(game, h.hakem)]++;
        });
        if (brokenHakem.team1 >= 3 && brokenHakem.team1 > brokenHakem.team2) updatePlayerBadges(newBadges.teams, 'team1', 'shekarchi_hakem', true);
        if (brokenHakem.team2 >= 3 && brokenHakem.team2 > brokenHakem.team1) updatePlayerBadges(newBadges.teams, 'team2', 'shekarchi_hakem', true);

        if (team1Score < team2Score && diff > threshold) {
            updatePlayerBadges(newBadges.teams, 'team1', 'be_khodet_bia', true);
        } else if (team1Score < team2Score && wasBehindT1) {
            updatePlayerBadges(newBadges.teams, 'team1', 'shoma_mitoonid', true);
        } else if (team1Score > team2Score && wasBehindT1) {
            updatePlayerBadges(newBadges.teams, 'team1', 'bazgasht_ghahremanane', true);
        }
    
        if (team2Score < team1Score && diff > threshold) {
            updatePlayerBadges(newBadges.teams, 'team2', 'be_khodet_bia', true);
        } else if (team2Score < team1Score && wasBehindT2) {
            updatePlayerBadges(newBadges.teams, 'team2', 'shoma_mitoonid', true);
        } else if (team2Score > team1Score && wasBehindT2) {
            updatePlayerBadges(newBadges.teams, 'team2', 'bazgasht_ghahremanane', true);
        }
        
        // --- 4. COMPARE AND GENERATE CHANGES ---
        const badgeLog = {};

        const diffBadges = (oldB, newB, holderKey, holderType) => {
            const added = newB.filter(b => !oldB.includes(b));
            const removed = oldB.filter(b => !newB.includes(b));
            added.forEach(b => {
                 if(!badgeLog[b]) badgeLog[b] = { added: [], removed: [] };
                 badgeLog[b].added.push({key: holderKey, type: holderType});
            });
            removed.forEach(b => {
                if(!badgeLog[b]) badgeLog[b] = { added: [], removed: [] };
                badgeLog[b].removed.push({key: holderKey, type: holderType});
            });
        };

        ['p1', 'p2', 'p3', 'p4'].forEach(pKey => {
            diffBadges(oldBadges.hakems[pKey] || [], newBadges.hakems[pKey] || [], pKey, 'player');
            diffBadges(oldBadges.dealers[pKey] || [], newBadges.dealers[pKey] || [], pKey, 'player');
        });
        
        diffBadges(oldBadges.teams.team1 || [], newBadges.teams.team1 || [], 'team1', 'team');
        diffBadges(oldBadges.teams.team2 || [], newBadges.teams.team2 || [], 'team2', 'team');

        const changes = Object.keys(badgeLog).filter(id => badgeData[id]).map(badgeId => { // skip retired badge ids (old suit badges)
            const change = badgeLog[badgeId];
            const badgeChip = `<span class="badge-chip" data-badge-id="${badgeId}">${badgeData[badgeId].name}</span>`;
            
            const getName = (item) => {
                if (item.type === 'player') return toPersianName(game.players[item.key]);
                if (item.type === 'team') {
                    return (game.teamNames && (game.teamNames[item.key] || '').trim()) ? teamLabel(game, item.key) : `تیم ${teamLabel(game, item.key)}`;
                }
            };

            const addedNames = change.added.map(getName).join(' و ');
            const removedNames = change.removed.map(getName).join(' و ');

            let message = `نشان ${badgeChip} `;
            if (removedNames) message += `از ${removedNames} پس گرفته شد`;
            if (addedNames && removedNames) message += ` و به ${addedNames} اعطا شد.`;
            else if (addedNames) message += `به ${addedNames} اعطا شد.`;
            else message += '.';
            
            return message;
        });
        
        return { newBadges, changes };
    };

    // --- IMPORT/EXPORT ---
    const exportSingleGame = (gameId) => {
        const game = findGame(gameId);
        if (!game) return;
        const dataStr = JSON.stringify(game, null, 2);
        const dataUri = 'data:application/json;charset=utf-8,'+ encodeURIComponent(dataStr);
        const exportFileName = `shelem_game_${game.name.replace(/ /g, '_')}.json`;
        
        const linkElement = document.createElement('a');
        linkElement.setAttribute('href', dataUri);
        linkElement.setAttribute('download', exportFileName);
        linkElement.click();
    };

    // --- EVENT LISTENERS ---
    document.getElementById('new-game-btn').addEventListener('click', () => showNewGameModal());
    document.getElementById('rules-btn').addEventListener('click', () => navigateTo('rules-page'));
    
    document.getElementById('export-btn').addEventListener('click', () => {
        const dataStr = JSON.stringify(state.games, null, 2);
        const dataUri = 'data:application/json;charset=utf-8,'+ encodeURIComponent(dataStr);
        const exportFileDefaultName = `shelem_backup_${moment().format('jYYYY-jMM-jDD')}.json`;
        
        const linkElement = document.createElement('a');
        linkElement.setAttribute('href', dataUri);
        linkElement.setAttribute('download', exportFileDefaultName);
        linkElement.click();
    });

    document.getElementById('import-file').addEventListener('change', (event) => {
        const file = event.target.files[0];
        if (!file) return;
        
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const importedData = JSON.parse(e.target.result);
                if (Array.isArray(importedData)) { // Full backup
                    const modalHtml = `
                        <div class="modal-header"><h2>ورود اطلاعات کلی</h2></div>
                        <p>یک فایل پشتیبان کلی انتخاب شده. چه کاری انجام شود؟</p>
                        <div class="button-grid import-options" style="grid-template-columns: 1fr; gap: 0.5rem;">
                            <button class="grid-btn" data-action="merge-new"><strong>ادغام:</strong> فقط بازی‌هایی که از قبل وجود ندارند را وارد کن.</button>
                            <button class="grid-btn" data-action="smart-merge"><strong>ادغام هوشمند:</strong> اگر بازی با شناسه تکراری وجود دارد، نسخه‌ی جدیدتر را نگه‌دار.</button>
                            <button class="grid-btn" data-action="import-as-new"><strong>وارد کردن همه به‌عنوان جدید:</strong> همه بازی‌های فایل را با شناسه جدید وارد کن.</button>
                            <button class="grid-btn" data-action="replace"><strong>جایگزینی همه:</strong> همه اطلاعات موجود را حذف کن و اطلاعات فایل را جایگزین آن کن.</button>
                            <button class="grid-btn" data-action="cancel"><strong>انصراف</strong></button>
                        </div>
                    `;
                    openModal(modalHtml, () => {
                        document.querySelectorAll('.import-options .grid-btn').forEach(btn => btn.addEventListener('click', (e) => {
                            const action = e.currentTarget.dataset.action;
                            const existingIds = new Set(state.games.map(g => g.id));
                            
                            if (action === 'merge-new') {
                                const newGames = importedData.filter(g => g && g.id && !existingIds.has(g.id));
                                state.games.push(...newGames);
                            } else if (action === 'replace') {
                                state.games = importedData;
                            } else if (action === 'import-as-new') {
                                const newGames = importedData.map(g => ({ ...g, id: generateUUID() }));
                                state.games.push(...newGames);
                            } else if (action === 'smart-merge') {
                                importedData.forEach(importedGame => {
                                    const existingGame = state.games.find(g => g.id === importedGame.id);
                                    if (existingGame) {
                                        if (importedGame.lastActivity > existingGame.lastActivity) {
                                            state.games = state.games.map(g => g.id === importedGame.id ? importedGame : g);
                                        }
                                    } else {
                                        state.games.push(importedGame);
                                    }
                                });
                            }
                            
                            if (action !== 'cancel') {
                                db.save();
                                renderHomePage();
                            }
                            closeModal();
                        }));
                    });
                } else if (importedData && importedData.id) { // Single game
                    const existingGame = state.games.find(g => g.id === importedData.id);
                    if (!existingGame) {
                        state.games.push(importedData);
                        db.save();
                        renderHomePage();
                    } else {
                        const isNewer = importedData.lastActivity > existingGame.lastActivity;
                        const modalHtml = `
                            <div class="modal-header"><h2>بازی تکراری یافت شد</h2></div>
                            <p>بازی <strong>"${importedData.name}"</strong> از قبل در برنامه شما وجود دارد.</p>
                            <p>اطلاعات فایل ${isNewer ? '<strong>جدیدتر</strong>' : 'قدیمی‌تر'} از اطلاعات موجود است.</p>
                            <div style="font-size: 0.9rem; color: #555; margin: 1rem 0;">
                                <div>نسخه فایل: ${toPersianDigits(importedData.hands.length)} دست، آخرین فعالیت: ${getPersianDateTime(importedData.lastActivity)}</div>
                                <div>نسخه موجود: ${toPersianDigits(existingGame.hands.length)} دست، آخرین فعالیت: ${getPersianDateTime(existingGame.lastActivity)}</div>
                            </div>
                            <div class="button-grid import-options" style="grid-template-columns: 1fr; gap: 0.5rem;">
                                <button class="grid-btn" data-action="replace"><strong>جایگزینی:</strong> اطلاعات فایل را جایگزین اطلاعات موجود کن.</button>
                                <button class="grid-btn" data-action="save-as-new"><strong>ذخیره به‌عنوان جدید:</strong> بازی موجود را نگه‌دار و این را به عنوان یک بازی جدید ذخیره کن.</button>
                                <button class="grid-btn" data-action="cancel"><strong>انصراف</strong></button>
                            </div>
                        `;
                        openModal(modalHtml, () => {
                            document.querySelectorAll('.import-options .grid-btn').forEach(btn => btn.addEventListener('click', (e) => {
                                const action = e.currentTarget.dataset.action;
                                if (action === 'replace') {
                                    state.games = state.games.map(g => g.id === importedData.id ? importedData : g);
                                } else if (action === 'save-as-new') {
                                    state.games.push({ ...importedData, id: generateUUID() });
                                }
                                
                                if (action !== 'cancel') {
                                    db.save();
                                    renderHomePage();
                                }
                                closeModal();
                            }));
                        });
                    }
                } else {
                    alert('فایل نامعتبر است.');
                }
            } catch (error) {
                alert('خطا در خواندن فایل.');
            }
        };
        reader.readAsText(file);
        event.target.value = '';
    });
    
    document.body.addEventListener('click', (e) => {
        if (e.target.closest('.delete-game-btn')) {
            const gameId = e.target.closest('.delete-game-btn').dataset.gameId;
            const game = findGame(gameId);
            const confirmationModalHtml = `
                <div class="modal-header"><h2>تایید حذف</h2></div>
                <p>آیا از حذف بازی «${game.name}» مطمئن هستید؟</p>
                <div class="summary-buttons">
                    <button id="confirm-delete-btn" class="btn btn-danger">بله، حذف کن</button>
                    <button id="cancel-delete-btn" class="btn btn-secondary">انصراف</button>
                </div>
            `;
            openModal(confirmationModalHtml, () => {
                document.getElementById('confirm-delete-btn').addEventListener('click', () => {
                    state.games = state.games.filter(g => g.id !== gameId);
                    db.save();
                    renderHomePage();
                    closeModal();
                });
                document.getElementById('cancel-delete-btn').addEventListener('click', closeModal);
            });
        }
        
        if (e.target.closest('.badge-chip')) {
            const badgeId = e.target.closest('.badge-chip').dataset.badgeId;
            const badge = badgeData[badgeId];
            if (badge) {
                // If a modal is already open, push its current state to the stack
                if (!modalContainer.classList.contains('hidden')) {
                    state.modalStack.push(modalContent.innerHTML);
                }
                const modalHtml = `
                    <div class="modal-header">
                        <h2>${badge.name}</h2>
                        <button class="modal-close-btn">&times;</button>
                    </div>
                    <p>${badge.description}</p>
                `;
                openModal(modalHtml);
            }
        }
    });

    window.addEventListener('scroll', () => {
        if (window.scrollY > 50) {
            appHeader.classList.add('scrolled');
            mainContent.classList.add('header-scrolled');
        } else {
            appHeader.classList.remove('scrolled');
            mainContent.classList.remove('header-scrolled');
        }
    });

    // --- INITIALIZATION ---
    const init = () => {
        db.load();
        // One-time silent badge refresh so newly added badges don't flood the popup on the next hand
        let badgesMigrated = false;
        state.games.forEach(g => { if (ensureBadgesCurrent(g)) badgesMigrated = true; });
        if (badgesMigrated) db.persist();
        if (reopenStaleFinished(state.games)) db.save();
        renderRulesBadges();
        state.history = [{ page: 'home-page', context: null }];
        updateUI('home-page', null);
    };

    init();
});
