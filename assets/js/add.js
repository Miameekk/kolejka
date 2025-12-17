const STORAGE_KEY = 'kolejkaState';

function defaultEtaForTier(tier) {
    if (tier === 'tier1') return '~1 godz.';
    if (tier === 'tier2') return '~2 godz.';
    return '~3 dni';
}

function tierForNumber(n){
    const num = Number(n) || 0;
    // Keep same mapping as main app: tier1 1..20, tier2 21..31, tier3 32+
    if (num >= 1 && num <= 20) return 'tier1';
    if (num >= 21 && num <= 31) return 'tier2';
    return 'tier3';
}

// local helper: compute next available number for a given tier (used when opener isn't available)
function computeNextNumberForTierLocal(tierKey){
    const ranges = {
        tier1: { min: 1, max: 20 },
        tier2: { min: 21, max: 31 },
        tier3: { min: 32, max: Infinity }
    };
    const range = ranges[tierKey];
    if (!range) return null;
    const s = loadState();
    const list = Array.isArray(s[tierKey]) ? s[tierKey] : [];
    const used = new Set(list.map(i=> Number(i.grade) || 0));
    if (isFinite(range.max)){
        for (let n = range.min; n <= range.max; n++){
            if (!used.has(n)) return n;
        }
        return null;
    }
    if (list.length === 0) return range.min;
    const max = list.reduce((m,it)=> Math.max(m, Number(it.grade)||0), 0);
    return Math.max(max, range.min) + 1;
}

function loadState() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return { tier1: [], tier2: [], tier3: [] };
        return JSON.parse(raw);
    } catch (e) {
        return { tier1: [], tier2: [], tier3: [] };
    }
}

function saveState(state) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
        console.error('save failed', e);
    }
}

window.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('add-form');
    // initialize custom select behavior
    initCustomSelect();
    // render existing entries in panel
    renderExisting();
    // quick next number button (fills the grade input with next number)
    const quickBtn = document.getElementById('quick-next');
    if (quickBtn){
        quickBtn.addEventListener('click', ()=>{
            const hidden = document.getElementById('tier');
            const selectedTier = hidden?.value || 'tier1';
            let next = null;
            if (window.opener && window.opener.kolejka && typeof window.opener.kolejka.computeNextNumberForTier === 'function'){
                try{ next = window.opener.kolejka.computeNextNumberForTier(selectedTier); }catch(e){}
            }
            if (!next){
                next = computeNextNumberForTierLocal(selectedTier);
            }
            const gradeInput = document.getElementById('grade');
            if (gradeInput && next) gradeInput.value = String(next);
            if (!next) showNotify('Brak wolnych numerów w wybranym tierze');
        });
    }
    // wire clear all button
    const clearBtn = document.getElementById('clear-all');
    if (clearBtn) clearBtn.addEventListener('click', ()=>{
        if (!confirm('Na pewno wyczyścić całą kolejkę?')) return;
        // prefer opener
        if (window.opener && window.opener.kolejka && typeof window.opener.kolejka.clearAll === 'function'){
            window.opener.kolejka.clearAll();
            showNotify('Kolejka wyczyszczona');
            renderExisting();
            return;
        }
        // fallback: clear localStorage state
        const s = { tier1:[], tier2:[], tier3:[] };
        saveState(s);
        showNotify('Kolejka wyczyszczona (offline)');
        renderExisting();
    });
    form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        let grade = form.elements['grade'].value.trim();
        const etaInput = form.elements['eta'].value.trim();
        const hidden = document.getElementById('tier');
        const selectedTier = hidden?.value || 'tier1';

        let num = null;
        if (!grade){
            // auto-assign next number for selected tier
            if (window.opener && window.opener.kolejka && typeof window.opener.kolejka.computeNextNumberForTier === 'function'){
                try{ num = window.opener.kolejka.computeNextNumberForTier(selectedTier); }catch(e){ console.warn(e); }
            }
            if (!num) num = computeNextNumberForTierLocal(selectedTier);
            if (!num){ alert('Brak wolnych numerów w wybranym tierze.'); return; }
        } else {
            if (isNaN(Number(grade))) { alert('Wprowadź poprawny numer (liczba)'); return; }
            num = Number(grade);
        }

        const computedTier = tierForNumber(num);
        const eta = etaInput || defaultEtaForTier(computedTier);

        // If opened as a popup from index.html, prefer calling opener method (keeps same in-memory state and triggers render)
        if (window.opener && window.opener.kolejka && typeof window.opener.kolejka.addEntryByNumber === 'function') {
            try {
                window.opener.kolejka.addEntryByNumber(num, eta);
                // show notify in this panel as well (opener shows its own)
                showNotify('Dodano wpis do ' + (computedTier === 'tier1' ? 'Tier I' : computedTier === 'tier2' ? 'Tier II' : 'Tier III'));
                // close the panel after a short delay
                setTimeout(() => window.close(), 200);
                return;
            } catch (err) {
                console.warn('Failed to call opener method, falling back to localStorage', err);
            }
        }

        // Fallback: write to localStorage directly
        const state = loadState();
        const entry = {
            id: String(Date.now()) + '-' + Math.random().toString(36).slice(2,6),
            grade: num,
            eta: eta,
            createdAt: Date.now()
        };
        if (computedTier === 'tier1') state.tier1.unshift(entry);
        else if (computedTier === 'tier2') state.tier2.unshift(entry);
        else state.tier3.unshift(entry);

        saveState(state);
        showNotify('Dodano wpis (offline). Możesz zamknąć okno.');
        // refresh list in panel
        renderExisting();
    });
});

/* panel-side notification */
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
    requestAnimationFrame(()=> n.classList.add('show'));
    setTimeout(()=>{ n.classList.remove('show'); setTimeout(()=> n.remove(), 300); }, timeout);
}

/* Render existing entries in the add panel so user can edit/delete */
function renderExisting(){
    const s = loadState();
    const map = { tier1: s.tier1, tier2: s.tier2, tier3: s.tier3 };
    ['tier1','tier2','tier3'].forEach(tk => {
        const listEl = document.querySelector(`.${tk}-list`);
        if (!listEl) return;
        listEl.innerHTML = '';
        map[tk].forEach(item => {
            const li = document.createElement('li');
            li.dataset.id = item.id;
            const left = document.createElement('span');
            left.textContent = String(item.grade) + ' — ' + (item.eta || '');
            const actions = document.createElement('span');
            actions.style.marginLeft = '10px';
            // edit
            const edit = document.createElement('button');
            edit.type = 'button';
            edit.className = 'btn-edit';
            edit.dataset.action = 'edit';
            edit.dataset.id = item.id;
            edit.dataset.tier = tk;
            edit.textContent = 'Edytuj';
            edit.style.marginRight = '8px';
            // call
            const call = document.createElement('button');
            call.type = 'button';
            call.className = 'btn-call';
            call.dataset.action = 'call';
            call.dataset.id = item.id;
            call.dataset.tier = tk;
            call.textContent = 'Zawołaj';
            call.style.marginRight = '8px';
            // delete
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'btn-del';
            del.dataset.action = 'delete';
            del.dataset.id = item.id;
            del.dataset.tier = tk;
            del.textContent = 'Usuń';

            actions.appendChild(edit);
            actions.appendChild(call);
            actions.appendChild(del);

            li.appendChild(left);
            li.appendChild(actions);
            listEl.appendChild(li);
        });
    });
}

// delegation for edit/delete in panel
document.addEventListener('click', (e)=>{
    const btn = e.target.closest('button[data-action]');
    if (!btn || !document.getElementById('existing-entries')) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;
    const tier = btn.dataset.tier;

    // DELETE
    if (action === 'delete'){
        if (!confirm('Na pewno usunąć wpis?')) return;
        // Prefer calling opener
        if (window.opener && window.opener.kolejka && typeof window.opener.kolejka.removeEntry === 'function'){
            window.opener.kolejka.removeEntry(tier, id);
            showNotify('Usunięto wpis.');
            // opener will update via its render
            renderExisting();
            return;
        }
        // fallback: remove from localStorage
        const s = loadState();
        s[tier] = s[tier].filter(i=> i.id !== id);
        saveState(s);
        showNotify('Usunięto wpis (offline).');
        renderExisting();
        return;
    }

    // CALL (Zawołaj) — handle before edit to avoid nested logic bugs
    if (action === 'call'){
        // find item to get its number
        const s = loadState();
        const list = s[tier] || [];
        const item = list.find(i=> i.id === id);
        if (!item) return;
        const number = item.grade;
        // prefer opener
        if (window.opener && window.opener.kolejka && typeof window.opener.kolejka.callNumber === 'function'){
            try{
                window.opener.kolejka.callNumber(number);
                showNotify('Wywołano numer ' + number);
            }catch(err){ console.warn('call via opener failed', err); showNotify('Błąd wywołania'); }
            return;
        }
        // fallback: write to a dedicated localStorage key that main listens to
        try{
            // add ts to ensure storage event triggers with new value
            localStorage.setItem('kolejkaCall', JSON.stringify({ number, ts: Date.now() }));
            showNotify('Wywołano numer (offline) ' + number);
        }catch(e){ console.error(e); showNotify('Błąd wywołania'); }
        return;
    }

    // EDIT
    if (action === 'edit'){
        const s = loadState();
        const list = s[tier] || [];
        const item = list.find(i=> i.id === id);
        if (!item) return;
        const newNum = prompt('Nowy numer w kolejce:', String(item.grade));
        if (newNum === null) return; // cancelled
        if (String(newNum).trim() === '' || isNaN(Number(newNum))) { showNotify('Niepoprawny numer'); return; }
        const newEta = prompt('Nowy oczekiwany czas (np. ~1 godz.):', item.eta || '');

        // prefer opener edit (new signature: editEntry(id, newGrade, newEta))
        if (window.opener && window.opener.kolejka && typeof window.opener.kolejka.editEntry === 'function'){
            try{
                const ok = window.opener.kolejka.editEntry(id, Number(newNum), newEta || '');
                if (ok) showNotify('Zaktualizowano wpis.');
            }catch(err){ console.warn('edit via opener failed', err); showNotify('Błąd edycji'); }
            renderExisting();
            return;
        }

        // fallback: edit localStorage and move between tiers if needed
        // find item across tiers
        const tiers = ['tier1','tier2','tier3'];
        let foundTier = null, idx = -1;
        for (const t of tiers){
            idx = s[t].findIndex(i=> i.id === id);
            if (idx !== -1){ foundTier = t; break; }
        }
        if (foundTier === null) return;
        const itemIdx = idx;
        const foundItem = s[foundTier][itemIdx];
        foundItem.grade = Number(newNum);
        foundItem.eta = newEta || foundItem.eta;
        const newTier = tierForNumber(foundItem.grade);
        if (newTier !== foundTier){
            // move
            s[foundTier].splice(itemIdx,1);
            s[newTier].unshift(foundItem);
        }
        saveState(s);
        showNotify('Zaktualizowano wpis (offline).');
        renderExisting();
    }
});

/* Custom select initialization: toggling options and syncing hidden input */
function initCustomSelect(){
    const custom = document.querySelector('.custom-select');
    if (!custom) return;
    const trigger = custom.querySelector('.custom-select__trigger');
    const options = Array.from(custom.querySelectorAll('.custom-select__option'));
    const hidden = document.getElementById('tier');

    // open/close helper
    function close() {
        custom.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
        custom.querySelector('.custom-select__options').setAttribute('aria-hidden','true');
    }
    function open() {
        custom.classList.add('open');
        trigger.setAttribute('aria-expanded', 'true');
        custom.querySelector('.custom-select__options').setAttribute('aria-hidden','false');
    }

    // set initial selection from hidden input
    const initial = hidden?.value || custom.dataset.value || 'tier1';
    const currentOption = options.find(o=>o.dataset.value===initial);
    if (currentOption) trigger.textContent = currentOption.textContent;

    trigger.addEventListener('click', (e)=>{
        e.stopPropagation();
        if (custom.classList.contains('open')) close(); else open();
    });

    options.forEach(opt => {
        opt.addEventListener('click', (ev)=>{
            ev.stopPropagation();
            const v = opt.dataset.value;
            // set hidden input
            if (hidden) hidden.value = v;
            // update visible label
            trigger.textContent = opt.textContent;
            // mark selected for styling
            options.forEach(o=>o.removeAttribute('aria-selected'));
            opt.setAttribute('aria-selected','true');
            close();
        });
    });

    // close on outside click / escape
    document.addEventListener('click', (e)=>{ if (!custom.contains(e.target)) close(); });
    document.addEventListener('keydown', (e)=>{ if (e.key === 'Escape') close(); });
}
