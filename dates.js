// ==================== УТИЛИТЫ: ДАТЫ ====================
// Чистые функции для работы с датами. Ни от чего не зависят.
// Обычный скрипт (без модулей) — функции доступны глобально, как раньше.

// Формат даты страны пекарни (countries.js, dateFmt): 'mdy' | 'iso' | 'dmy' | null (ДД.ММ.ГГГГ)
function orgDateFmt() {
    try { return (typeof orgCountryCard === 'function' && (orgCountryCard() || {}).dateFmt) || null; } catch (e) { return null; }
}

// Полная дата из ГГГГ-ММ-ДД в записи страны: США ММ/ДД/ГГГГ, Канада и Литва ГГГГ-ММ-ДД,
// Великобритания и ОАЭ ДД/ММ/ГГГГ, остальные ДД.ММ.ГГГГ
function formatDateDMY(isoDate) {
    if (!isoDate) return '';
    const [y, m, d] = isoDate.split('-');
    const fmt = orgDateFmt();
    if (fmt === 'mdy') return `${m}/${d}/${y}`;
    if (fmt === 'iso') return `${y}-${m}-${d}`;
    if (fmt === 'dmy') return `${d}/${m}/${y}`;
    return `${d}.${m}.${y}`;
}

// Короткая дата без года (v1053): день и месяц словом — «17 дек», «Dec 17», «gruod. 17».
// Месяц — на языке приложения, порядок «Dec 17» — только для страны с записью ММ/ДД (США).
// withYear — с двумя цифрами года: «17 дек ’25»
const SHORT_MONTHS = {
    ru: ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'],
    uk: ['січ', 'лют', 'бер', 'квіт', 'трав', 'черв', 'лип', 'серп', 'вер', 'жовт', 'лист', 'груд'],
    lt: ['saus.', 'vas.', 'kov.', 'bal.', 'geg.', 'birž.', 'liep.', 'rugp.', 'rugs.', 'spal.', 'lapkr.', 'gruod.'],
    en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    de: ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sept.', 'Okt.', 'Nov.', 'Dez.'],
    pl: ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru']
};
function formatDateDM(isoDate, withYear) {
    if (!isoDate) return '';
    const [y, m, d] = String(isoDate).slice(0, 10).split('-');
    if (!d) return '';
    const lang = (typeof currentLang !== 'undefined' && SHORT_MONTHS[currentLang]) ? currentLang : 'en';
    const mon = SHORT_MONTHS[lang][Number(m) - 1];
    if (!mon) return '';
    const day = Number(d);
    let out;
    if (lang === 'lt' || (lang === 'en' && orgDateFmt() === 'mdy')) out = `${mon}\u00a0${day}`;
    else if (lang === 'de') out = `${day}.\u00a0${mon}`;
    else out = `${day}\u00a0${mon}`;
    return withYear ? `${out} ’${y.slice(2)}` : out;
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
    return (typeof currentLang !== 'undefined' && currentLang === 'ru') ? MONTH_NAMES_RU[monthIdx0] : MONTH_NAMES_EN[monthIdx0];
}

// Локаль для дат по языку интерфейса
function dateLocale() {
    try { const c = (typeof orgCountryCard === 'function' && orgCountryCard()) || {}; if (c.dateLoc) return c.dateLoc; if (c.dateFmt === 'mdy') return 'en-US'; if (c.dateFmt === 'iso') return 'en-CA'; } catch (e) { }   // числовые даты по стране
    return ({ ru: 'ru-RU', uk: 'uk-UA', lt: 'lt-LT', en: 'en-GB' })[typeof currentLang !== 'undefined' ? currentLang : 'ru'] || 'en-GB';
}
