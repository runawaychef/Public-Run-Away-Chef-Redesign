// ==================== УТИЛИТЫ: ДАТЫ ====================
// Чистые функции для работы с датами. Ни от чего не зависят.
// Обычный скрипт (без модулей) — функции доступны глобально, как раньше.

// Форматирование даты ГГГГ-ММ-ДД: по умолчанию ДД.ММ.ГГГГ; по карточке страны пекарни (countries.js, dateFmt) —
// США ММ/ДД/ГГГГ, Канада ГГГГ-ММ-ДД (v1038)
function formatDateDMY(isoDate) {
    if (!isoDate) return '';
    const [y, m, d] = isoDate.split('-');
    let fmt = null;
    try { fmt = (typeof orgCountryCard === 'function' && (orgCountryCard() || {}).dateFmt) || null; } catch (e) { fmt = null; }
    if (fmt === 'mdy') return `${m}/${d}/${y}`;
    if (fmt === 'iso') return `${y}-${m}-${d}`;
    return `${d}.${m}.${y}`;
}

// Понедельник недели, содержащей дату d
function getMondayOf(d) {
    const date = new Date(d);
    const day = date.getDay(); // 0=Sun..6=Sat
    const diff = day === 0 ? -6 : 1 - day;
    date.setDate(date.getDate() + diff);
    date.setHours(0, 0, 0, 0);
    return date;
}

// Возвращает Date — понедельник текущей недели (в локальном времени)
function getCurrentWeekStart() {
    return getMondayOf(orgNowDate());
}

// Возвращает строку YYYY-MM-DD — понедельник текущей недели
function getCurrentWeekStartStr() {
    const d = getCurrentWeekStart();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

const MONTH_NAMES_RU = [
    'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'
];
const MONTH_NAMES_EN = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
];

// Название месяца (0-индекс) на текущем языке приложения. Для русского — в
// родительном падеже ("за июля" уже само по себе устоявшийся у Сержа вариант
// в этом проекте, сохраняем как есть), для английского падежей нет.
function monthName(monthIdx0) {
    return (typeof currentLang !== 'undefined' && currentLang === 'en') ? MONTH_NAMES_EN[monthIdx0] : MONTH_NAMES_RU[monthIdx0];
}

// Локаль для дат по языку интерфейса
function dateLocale() {
    try { const f = (typeof orgCountryCard === 'function' && (orgCountryCard() || {}).dateFmt) || null; if (f === 'mdy') return 'en-US'; if (f === 'iso') return 'en-CA'; } catch (e) { }   // v1038: числовые даты по стране (США ММ/ДД/ГГГГ, Канада ГГГГ-ММ-ДД)
    return ({ ru: 'ru-RU', uk: 'uk-UA', lt: 'lt-LT', en: 'en-GB' })[typeof currentLang !== 'undefined' ? currentLang : 'ru'] || 'en-GB';
}
