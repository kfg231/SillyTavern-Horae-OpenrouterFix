/**
 * Horae - 可搜索的模型选择框
 *
 * 原生 <select> 仍是唯一数据源：选项由外部填充，选中后回写 value 并派发 change，
 * 因此既有的设置读写逻辑无需改动。
 */

let _uid = 0;

/** 按空格分词，全部命中才算匹配（不区分大小写），如 "qwen embed" → qwen/qwen3-embedding-8b */
export function filterModels(models, query) {
    const tokens = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return [...models];
    return models.filter(m => {
        const name = m.toLowerCase();
        return tokens.every(token => name.includes(token));
    });
}

/**
 * @param {HTMLSelectElement|null} select
 * @param {(key: string, vars?: object) => string} t
 */
export function enhanceModelSelect(select, t) {
    if (!select || select.dataset.horaeCombobox) return;
    select.dataset.horaeCombobox = '1';

    const uid = `horae-model-combobox-${++_uid}`;
    const wrap = document.createElement('div');
    wrap.className = 'horae-model-combobox';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'horae-model-combobox-input';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.placeholder = t('modelSelect.placeholder');
    input.setAttribute('data-i18n', '[placeholder]modelSelect.placeholder');
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', uid);

    const list = document.createElement('div');
    list.id = uid;
    list.className = 'horae-model-combobox-list';
    list.setAttribute('role', 'listbox');
    list.hidden = true;

    const label = select.closest('.horae-setting-item')?.querySelector('label');
    if (label) {
        label.id = label.id || `${uid}-label`;
        input.setAttribute('aria-labelledby', label.id);
        list.setAttribute('aria-labelledby', label.id);
    }

    select.before(wrap);
    wrap.append(input, list, select);
    select.style.display = 'none';

    let activeIndex = -1;

    const isOpen = () => !list.hidden;
    const rows = () => [...list.querySelectorAll('[role="option"]')];
    const syncInput = () => {
        input.value = select.value;
        input.title = select.value;
    };

    function setActive(index) {
        const items = rows();
        activeIndex = items.length ? (index + items.length) % items.length : -1;
        items.forEach((el, i) => el.classList.toggle('active', i === activeIndex));
        const current = items[activeIndex];
        if (current) {
            input.setAttribute('aria-activedescendant', current.id);
            current.scrollIntoView({ block: 'nearest' });
        } else {
            input.removeAttribute('aria-activedescendant');
        }
    }

    function addRow(value, text, className = '') {
        const row = document.createElement('div');
        row.id = `${uid}-option-${list.childElementCount}`;
        row.className = `horae-model-combobox-option ${className}`.trim();
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', String(value === select.value));
        row.dataset.value = value;
        row.textContent = text;
        list.appendChild(row);
    }

    function render(query) {
        const labels = new Map([...select.options].filter(o => o.value).map(o => [o.value, o.textContent]));
        const matches = filterModels([...labels.keys()], query);
        const custom = query.trim();

        list.textContent = '';
        for (const value of matches) addRow(value, labels.get(value));
        if (!matches.length) {
            const empty = document.createElement('div');
            empty.className = 'horae-model-combobox-empty';
            empty.textContent = t(labels.size ? 'modelSelect.noMatch' : 'modelSelect.notFetched');
            list.appendChild(empty);
        }
        // 列表拉取失败或服务商未返回该模型时，仍可直接使用输入的名称
        if (custom && !labels.has(custom)) {
            addRow(custom, t('modelSelect.useCustom', { name: custom }), 'custom');
        }
        // 输入时默认高亮第一项；仅打开时高亮当前已选项
        setActive(query ? 0 : rows().findIndex(el => el.dataset.value === select.value));
    }

    function open(query = '') {
        list.hidden = false;
        input.setAttribute('aria-expanded', 'true');
        render(query);
    }

    function close() {
        list.hidden = true;
        activeIndex = -1;
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
        syncInput();
    }

    function choose(value) {
        // 值未变化时不派发 change：更换 Embedding 模型会清空向量索引
        const changed = value !== select.value;
        if (changed) {
            if (![...select.options].some(o => o.value === value)) {
                select.prepend(new Option(value, value));
            }
            select.value = value;
        }
        close();
        if (changed) select.dispatchEvent(new Event('change', { bubbles: true }));
    }

    input.addEventListener('focus', () => { input.select(); open(); });
    input.addEventListener('click', () => { if (!isOpen()) open(); });
    input.addEventListener('blur', close);
    input.addEventListener('input', () => open(input.value));
    // 搜索文本本身不是设置值，不让它的 change 冒泡出去
    input.addEventListener('change', e => e.stopPropagation());
    input.addEventListener('keydown', e => {
        if (e.isComposing) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!isOpen()) { open(); return; }
            const step = e.key === 'ArrowDown' ? 1 : -1;
            setActive(activeIndex < 0 && step < 0 ? -1 : activeIndex + step);
        } else if (e.key === 'Enter') {
            e.preventDefault();
            const row = isOpen() ? rows()[activeIndex] : null;
            if (row) choose(row.dataset.value);
        } else if (e.key === 'Escape' && isOpen()) {
            e.preventDefault();
            e.stopPropagation();
            close();
        }
    });

    // 阻止默认行为以保留输入框焦点，否则 blur 会先于 click 关闭列表
    list.addEventListener('mousedown', e => e.preventDefault());
    list.addEventListener('click', e => {
        const row = e.target.closest('[role="option"]');
        if (row) choose(row.dataset.value);
    });

    // 外部重新填充选项（拉取列表 / 载入设置）后同步显示
    new MutationObserver(() => {
        if (!isOpen()) syncInput();
        else render(input.value === select.value ? '' : input.value);
    }).observe(select, { childList: true });

    syncInput();
}
