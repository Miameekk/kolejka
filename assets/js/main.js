/* Main app logic: state, render, persistence (localStorage), and storage event handling */

const STORAGE_KEY = 'kolejkaState';

// Default state shape
const defaultState = {
    tier1: [],
    tier2: [],
    tier3: []
};

let state = loadState();

document.addEventListener('DOMContentLoaded', () => {
    // migrate state to new tier ranges (move items to correct tiers) and initial render
    migrateStateToRanges();
    render();

    // wire public 'get number' button
    const getBtn = document.getElementById('get-number');
    if (getBtn) {
        getBtn.addEventListener('click', () => {
            const next = computeNextNumber();
            // by default, public numbers go to tier3 (lowest priority)
            addEntryByNumber(next, undefined);
            // show fullscreen 'taken number' overlay (hospital-style)
            showTakenNumber(next);
        });
    }

    // Storage event - when another window/tab updates localStorage
    window.addEventListener('storage', (e) => {
        if (e.key === STORAGE_KEY) {
            state = loadState();
            render();
        }
        if (e.key === 'kolejkaCall'){
            try{
                const payload = JSON.parse(e.newValue);
                if (payload && payload.number) callNumber(payload.number);
                // clear the call key so multiple events aren't repeated
                localStorage.removeItem('kolejkaCall');
            }catch(err){ console.warn('bad kolejkacall', err); }
        }
    });

    // When this window/tab regains focus, reload state from localStorage in case it was cleared
    window.addEventListener('focus', () => {
        try{
            const newState = loadState();
            // quick deep-compare via JSON to detect external changes (e.g., user cleared storage)
            if (JSON.stringify(newState) !== JSON.stringify(state)){
                state = newState;
                render();
            }
        }catch(err){ console.warn('failed reload on focus', err); }
    });
});

function loadState() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return structuredClone(defaultState);
        const parsed = JSON.parse(raw);
        // ensure keys exist
        return {
            tier1: Array.isArray(parsed.tier1) ? parsed.tier1 : [],
            tier2: Array.isArray(parsed.tier2) ? parsed.tier2 : [],
            tier3: Array.isArray(parsed.tier3) ? parsed.tier3 : []
        };
    } catch (err) {
        console.error('Failed to load state, resetting to default', err);
        return structuredClone(defaultState);
    }
}

function saveState() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
        console.error('Failed to save state', err);
    }
}

function render() {
    // For each tier, clear and render
    renderTier('tier-1', state.tier1);
    renderTier('tier-2', state.tier2);
    renderTier('tier-3', state.tier3);
}

function renderTier(cssClass, list) {
    const container = document.querySelector(`.${cssClass} .tier-list`);
    if (!container) return;
    // clear
    container.innerHTML = '';

    // render numbers in ascending order (smallest first)
    const sorted = Array.isArray(list) ? list.slice().sort((a,b)=> Number(a.grade) - Number(b.grade)) : [];

    sorted.forEach(item => {
        const li = document.createElement('li');
        li.dataset.id = item.id;

        const grade = document.createElement('span');
        grade.className = 'grade';
        grade.textContent = String(item.grade);

    // Only show the number tile on main page; ETA is displayed per-tier in the header
    li.appendChild(grade);

        container.appendChild(li);
    });
}

function addEntry(tierKey, grade, eta) {
    const entry = {
        id: String(Date.now()) + '-' + Math.random().toString(36).slice(2,6),
        grade: Number(grade),
        eta: eta || defaultEtaForTier(tierKey),
        createdAt: Date.now()
    };

    if (tierKey === 'tier1') state.tier1.unshift(entry);
    else if (tierKey === 'tier2') state.tier2.unshift(entry);
    else state.tier3.unshift(entry);

    saveState();
    render();
    showNotify('Dodano wpis do ' + (tierKey === 'tier1' ? 'Tier I' : tierKey === 'tier2' ? 'Tier II' : 'Tier III'));
}

function tierForNumber(n){
    const num = Number(n) || 0;
    // New mapping: tier1 = 1..20, tier2 = 21..31, tier3 = 32+
    if (num >= 1 && num <= 20) return 'tier1';
    if (num >= 21 && num <= 31) return 'tier2';
    return 'tier3';
}

// compute next available number for a given tier
function computeNextNumberForTier(tierKey){
    const ranges = {
        tier1: { min: 1, max: 20 },
        tier2: { min: 21, max: 31 },
        tier3: { min: 32, max: Infinity }
    };
    const range = ranges[tierKey];
    if (!range) return null;
    const list = Array.isArray(state[tierKey]) ? state[tierKey] : [];
    const used = new Set(list.map(i=> Number(i.grade) || 0));

    // For finite ranges, pick the smallest unused number in [min..max]
    if (isFinite(range.max)){
        for (let n = range.min; n <= range.max; n++){
            if (!used.has(n)) return n;
        }
        // none available
        return null;
    }

    // For open-ended tier (tier3), pick max(existing, min) + 1 or min if empty
    if (list.length === 0) return range.min;
    const max = list.reduce((m,it)=> Math.max(m, Number(it.grade)||0), 0);
    return Math.max(max, range.min) + 1;
}

// migrate existing state if items are in incorrect tiers (based on numeric ranges)
function migrateStateToRanges(){
    // flatten
    const all = [...(state.tier1||[]), ...(state.tier2||[]), ...(state.tier3||[])];
    const newState = { tier1: [], tier2: [], tier3: [] };
    all.forEach(it => {
        const t = tierForNumber(it.grade);
        newState[t].push(it);
    });
    // sort ascending inside each tier for consistency
    ['tier1','tier2','tier3'].forEach(t=>{
        newState[t].sort((a,b)=> Number(a.grade) - Number(b.grade));
    });
    state = newState;
    saveState();
}

function addEntryByNumber(number, eta){
    const tier = tierForNumber(number);
    addEntry(tier, number, eta || defaultEtaForTier(tier));
}

function computeNextNumber(){
    // find max grade value across all tiers and return +1
    const all = [...state.tier1, ...state.tier2, ...state.tier3];
    if (all.length === 0) return 1;
    const max = all.reduce((m, it) => Math.max(m, Number(it.grade) || 0), 0);
    return max + 1;
}

function removeEntry(tierKey, id) {
    if (tierKey === 'tier1') state.tier1 = state.tier1.filter(i => i.id !== id);
    else if (tierKey === 'tier2') state.tier2 = state.tier2.filter(i => i.id !== id);
    else state.tier3 = state.tier3.filter(i => i.id !== id);

    saveState();
    render();
    showNotify('Usunięto wpis z ' + (tierKey === 'tier1' ? 'Tier I' : tierKey === 'tier2' ? 'Tier II' : 'Tier III'));
}

function editEntry(id, newGrade, newEta) {
    // find across all tiers
    const lists = ['tier1','tier2','tier3'];
    let found = null;
    let foundTier = null;
    for (const t of lists){
        const idx = state[t].findIndex(i=> i.id === id);
        if (idx !== -1){ found = idx; foundTier = t; break; }
    }
    if (found === null) return false;
    const entry = state[foundTier][found];
    const oldGrade = entry.grade;
    entry.grade = Number(newGrade);
    entry.eta = newEta;

    const newTier = tierForNumber(entry.grade);
    if (newTier !== foundTier){
        // move
        state[foundTier].splice(found,1);
        state[newTier].unshift(entry);
        saveState();
        render();
        showNotify(`Zaktualizowano wpis i przeniesiono z ${foundTier} do ${newTier}`);
        return true;
    }

    saveState();
    render();
    showNotify('Zaktualizowano wpis');
    return true;
}

// simple toast notification (slides from right)
function showNotify(text, timeout = 3000) {
    let container = document.querySelector('.notify-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'notify-container';
        document.body.appendChild(container);
    }
    const n = document.createElement('div');
    n.className = 'notify';
    n.textContent = text;
    container.appendChild(n);
    // allow CSS animation
    requestAnimationFrame(()=> n.classList.add('show'));
    setTimeout(()=>{ n.classList.remove('show'); setTimeout(()=> n.remove(), 300); }, timeout);
}

// clear all entries
function clearAll(){
    state.tier1 = [];
    state.tier2 = [];
    state.tier3 = [];
    // remove storage key so other tabs/windows receive a removal event and reset too
    try {
        localStorage.removeItem(STORAGE_KEY);
    } catch (err) {
        // fallback to saving empty state
        saveState();
    }
    render();
    showNotify('Wyczyszczono kolejkę');
}

// show a centered call overlay with number and message; disappears after 10s
function callNumber(number){
    if (number === undefined || number === null) return;
    const num = Number(number);

    // Remove the first matching entry (by grade) from the state
    try{
        const tiers = ['tier1','tier2','tier3'];
        let removed = false;
        for (const t of tiers){
            const idx = state[t].findIndex(i => Number(i.grade) === num);
            if (idx !== -1){
                state[t].splice(idx, 1);
                removed = true;
                break;
            }
        }
        if (removed){
            saveState();
            render();
            showNotify('Wywołano numer ' + String(num) + ' i usunięto z kolejki');
        } else {
            showNotify('Wywołano numer ' + String(num));
        }
    }catch(err){ console.warn('callNumber remove failed', err); }

    // create overlay
    let overlay = document.querySelector('.call-overlay');
    if (overlay) overlay.remove();
    overlay = document.createElement('div');
    overlay.className = 'call-overlay';
    overlay.innerHTML = `<div class="call-card"><div class="call-num">${String(num)}</div><div class="call-text">Zapraszamy na poprawę</div></div>`;
    document.body.appendChild(overlay);
    // auto remove after 10s
    setTimeout(()=>{
        overlay.classList.add('hide');
        setTimeout(()=> overlay.remove(), 400);
    }, 3000);
}

// show fullscreen taken-number overlay (for public users taking a number)
function showTakenNumber(number){
        // remove existing if any
        let ov = document.querySelector('.taken-overlay');
        if (ov) ov.remove();
        ov = document.createElement('div');
        ov.className = 'taken-overlay';
        ov.innerHTML = `
            <div class="taken-card">
                <div class="taken-label">Twój numer</div>
                <div class="taken-number">${String(number)}</div>
                <div class="taken-sub">Miłego czekania w kolejce :)</div>
            </div>
        `;
        document.body.appendChild(ov);
        // animate in
        requestAnimationFrame(()=> ov.classList.add('show'));
        // auto hide after 10s
        setTimeout(()=>{
                ov.classList.remove('show');
                setTimeout(()=> ov.remove(), 420);
        }, 3000);
}

function defaultEtaForTier(tierKey) {
    if (tierKey === 'tier1') return '~1 godz.';
    if (tierKey === 'tier2') return '~2 godz.';
    return '~3 dni';
}

// expose addEntry globally so add.html (separate window) could call via window.opener if needed
// expose public API for admin panel/opener windows
// expose addEntry globally so add.html (separate window) could call via window.opener if needed
window.kolejka = { addEntry, addEntryByNumber, removeEntry, editEntry, tierForNumber, showNotify, clearAll, callNumber, computeNextNumber, showTakenNumber, computeNextNumberForTier };
