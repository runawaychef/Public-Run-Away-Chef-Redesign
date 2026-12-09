// ==================== ЛОКАЛЬНЫЙ КЭШ ДАННЫХ (мгновенный запуск) ====================
// Android регулярно выгружает процесс WebAPK из памяти в фоне (даже установленный
// на главный экран) — при каждом возврате в приложение без этого модуля происходит
// полный цикл заново: HTML → запрос к Supabase → пусто/сплэш, что ощущается как
// заметное мигание почти на секунду при каждом переключении между приложениями.
//
// Решение — stale-while-revalidate: последний успешно загруженный набор данных
// сохраняется в localStorage. При старте, если снимок есть, интерфейс собирается
// из него МГНОВЕННО (без сплэша/спиннера), а актуальные данные тихо подгружаются
// в фоне и подменяют картинку, когда будут готовы.
//
// Обычный скрипт (без модулей) — функции доступны глобально.
// Зависит от: db (supabaseClient.js), глобальные переменные данных (главный скрипт),
// currentOrgId/currentEmployee и права (employees.js), initAuth/showAuthScreen (auth.js).

const APP_SNAPSHOT_KEY = 'appDataSnapshot_v1';

// true, если в текущей загрузке страницы интерфейс уже был мгновенно собран
// из кэша — используется в auth.js, чтобы не показывать спиннер/выбор сотрудника
// повторно поверх уже показанного приложения, а просто тихо освежить данные.
let _instantRestoreDone = false;

// Сигнализирует, что действительно есть что показать пользователю: либо
// экран входа (showAuthScreen), либо готовый авторизованный интерфейс —
// в том числе окно приветствия для нового пользователя (см. вызовы
// revealAppReady() в auth.js). Отдельно от initAuth()/_doShowAuthedApp()
// специально: при входе через Google initAuth() может резолвиться раньше,
// чем реально придёт событие onAuthStateChange('SIGNED_IN') и построится
// интерфейс — раньше на этот момент ориентировался сплэш-экран, из-за чего
// иногда успевал скрыться и показать пользователю недорисованное приложение
// ДО того, как появлялось окно приветствия (пойман на живом тестировании
// 16.07.2026). Теперь сплэш ждёт именно этот промис.
let _resolveAppReady = null;
const _appReadyPromise = new Promise(resolve => { _resolveAppReady = resolve; });
function revealAppReady() {
    if (_resolveAppReady) { _resolveAppReady(); _resolveAppReady = null; }
    // См. подробный комментарий у forceViewportRecalc() в index.html —
    // здесь же, а не только по window.load, потому что к этому моменту точно
    // случилась реальная тяжёлая отрисовка приложения (а не просто загрузка страницы).
    if (typeof forceViewportRecalc === 'function') forceViewportRecalc();
}
// Подстраховка: если revealAppReady() почему-то не вызовется вовсе (необработанная
// ошибка где-то в цепочке входа) — не даём сплэшу зависнуть навсегда.
setTimeout(revealAppReady, 8000);

// user_id, под которым был сохранён снимок, из которого мгновенно восстановили
// интерфейс — auth.js сверяет его с реально авторизованным пользователем,
// как только это станет известно, и если они не совпадают (снимок остался от
// ДРУГОГО Google-аккаунта на этом же устройстве) — отменяет доверие к снимку
// вместо того чтобы тихо продолжать работать с чужой организацией.
let _snapshotAuthUserId = null;

// Сохраняет текущее состояние всех данных приложения одним снимком.
// Вызывается из loadAllData() после каждой успешной загрузки — чтобы кэш
// всегда был не старше последнего реального обращения к серверу.
// authUserId обязателен — без него при входе под ДРУГИМ Google-аккаунтом на
// том же устройстве/браузере старый снимок мог мгновенно подставиться и
// временно выдать чужую организацию за текущую (реальный случай, ловили на
// живом тестировании 15.07.2026: демо-данные ушли не в ту org).
async function saveAppSnapshot() {
    try {
        let authUserId = null;
        try {
            const { data } = await db.auth.getSession();
            authUserId = data?.session?.user?.id || null;
        } catch (e) { /* сеть недоступна — сохраняем без привязки, ниже просто не будем доверять такому снимку */ }

        const snapshot = {
            orders, cancelledOrders, customers, products, ingredients, semiFinished, employees,
            _orderPaidTotals, _orderCreditTotals, _consDue,
            _inventoryCache,
            currentOrgId, currentOrgName, currentOrgPlan, currentOrgPlanIsOverridden, currentOrgCreatedAt,
            currentOrgCustomersUsed, currentOrgOrdersUsed,
            currentOrgCurrency, currentOrgCountry, currentOrgVatPayer, currentOrgVatPayerFrom, currentOrgVatRate, currentOrgBccSelf, currentOrgTimezone, currentOrgMemoRemindDays, currentOrgPaymentMode, currentOrgCashNoInv, currentOrgInvoicingFrom, currentOrgProtected, currentOrgRole,
            currentEmployee,
            authUserId,
            savedAt: Date.now()
        };
        localStorage.setItem(APP_SNAPSHOT_KEY, JSON.stringify(snapshot));
    } catch (e) {
        // localStorage переполнен или недоступен (приватный режим) — не критично,
        // просто в этот раз не будет мгновенного запуска из кэша.
        console.warn('[cache] Не удалось сохранить снимок данных:', e);
    }
}

// Читает последний сохранённый снимок. Возвращает null, если снимка нет,
// он повреждён, или в нём нет сотрудника/организации (значит, кэш неполный —
// например, сохранение прервалось до входа — и восстанавливать из него нельзя).
function loadAppSnapshot() {
    try {
        const raw = localStorage.getItem(APP_SNAPSHOT_KEY);
        if (!raw) return null;
        const snapshot = JSON.parse(raw);
        if (!snapshot || !snapshot.currentEmployee || !snapshot.currentOrgId) return null;
        return snapshot;
    } catch (e) {
        console.warn('[cache] Не удалось прочитать снимок данных:', e);
        return null;
    }
}

function clearAppSnapshot() {
    try { localStorage.removeItem(APP_SNAPSHOT_KEY); } catch (e) { /* ignore */ }
}

// Мгновенно собирает интерфейс из сохранённого снимка — без сплэша, без сети.
// Вызывается один раз, из init(), до попытки любого обращения к серверу.
function restoreAppFromSnapshot(snapshot) {
    orders = snapshot.orders || [];
    cancelledOrders = snapshot.cancelledOrders || [];   // v983
    customers = snapshot.customers || [];
    products = snapshot.products || [];
    ingredients = snapshot.ingredients || [];
    semiFinished = snapshot.semiFinished || [];
    employees = snapshot.employees || [];
    _orderPaidTotals = snapshot._orderPaidTotals || {};
    _orderCreditTotals = snapshot._orderCreditTotals || {};   // v952
    _consDue = snapshot._consDue || {};
    _inventoryCache = snapshot._inventoryCache || {};
    currentOrgId = snapshot.currentOrgId;
    currentOrgName = snapshot.currentOrgName || '';
    currentOrgPlan = snapshot.currentOrgPlan || 'free';
    currentOrgPlanIsOverridden = !!snapshot.currentOrgPlanIsOverridden;
    currentOrgCreatedAt = snapshot.currentOrgCreatedAt || null;
    currentOrgCustomersUsed = snapshot.currentOrgCustomersUsed || 0;
    currentOrgOrdersUsed = snapshot.currentOrgOrdersUsed || 0;
    currentOrgCurrency = snapshot.currentOrgCurrency || 'EUR';
    currentOrgCountry = snapshot.currentOrgCountry || null;
    if (typeof applyI18n === 'function') applyI18n();   // v1021: названия налога по стране
    if (typeof applyCountryUnitUi === 'function') applyCountryUnitUi();   // v1022
    currentOrgVatPayer = !!snapshot.currentOrgVatPayer;
    currentOrgVatPayerFrom = snapshot.currentOrgVatPayerFrom || null;
    currentOrgVatRate = snapshot.currentOrgVatRate != null ? snapshot.currentOrgVatRate : 0.21;
    currentOrgBccSelf = !!snapshot.currentOrgBccSelf;
    currentOrgTimezone = snapshot.currentOrgTimezone || null;
    currentOrgMemoRemindDays = Number(snapshot.currentOrgMemoRemindDays) || 7;
    currentOrgPaymentMode = snapshot.currentOrgPaymentMode || 'order';
    currentOrgCashNoInv = !!snapshot.currentOrgCashNoInv;
    currentOrgInvoicingFrom = snapshot.currentOrgInvoicingFrom || null;
    currentOrgProtected = !!snapshot.currentOrgProtected;
    currentOrgRole = snapshot.currentOrgRole || null;
    currentEmployee = snapshot.currentEmployee;
    _snapshotAuthUserId = snapshot.authUserId || null;

    updateHeaderOrgName();
    applyPermissions(currentEmployee);
    applyPlanGating(); // сам заодно вызывает applyScreenAccessPermissions()

    document.getElementById('authScreen').classList.add('hidden');
    document.getElementById('loginScreen').classList.add('hidden');
    document.getElementById('appContent').classList.remove('app-locked');
    document.getElementById('settingsBtn').classList.remove('hidden');
    if (typeof currentTabId === 'undefined' || currentTabId === 'orders') {
        document.getElementById('ordersViewToggle')?.classList.remove('hidden');
    }
    if (typeof positionOrdersViewToggle === 'function') setTimeout(positionOrdersViewToggle, 150);
    document.getElementById('employeesManageBtn')?.classList.toggle('hidden', !hasPermission('can_manage_team'));
    document.getElementById('companyInfoBtnBlock')?.classList.toggle('hidden', !currentEmployee.is_owner);

    renderAllScreens();
    startPeriodicRefresh();
    refreshFab();
}

// Вызывается из auth.js (_doShowAuthedApp), когда сессия подтверждена валидной
// ПОСЛЕ того, как приложение уже мгновенно показано из кэша. Тихо, без единого
// спиннера, освежает организацию/права/данные и запускает realtime.
// Сюда НЕ включён processPendingInventory() — это фоновое списание склада не
// должно выполняться на потенциально устаревших кэшированных данных, только
// на свежих (внутри самого loadAllData()).
async function backgroundRefreshAfterInstantRestore() {
    try {
        await loadCurrentOrg();
        updateHeaderOrgName();
        await refreshCurrentEmployeePermissions();
        // Та же оптимизация, что и в selectEmployee() (employees.js) — loadInventory()
        // не зависит от loadAllData(), запускаем параллельно, а не строго друг за
        // другом. Перерисовываем экраны склада на всякий случай после — см.
        // подробный комментарий в employees.js.
        await Promise.all([loadAllData(true), loadInventory()]);
        if (typeof displayIngredients === 'function') displayIngredients();
        if (typeof displaySemiFinished === 'function') displaySemiFinished();
        // Чистка брошенных пустых черновиков — тот же набор вызовов, что и в selectEmployee()
        // (employees.js). Раньше при мгновенном запуске из кэша она не выполнялась вовсе.
        if (typeof cleanupAbandonedDrafts === 'function') await cleanupAbandonedDrafts();
        if (typeof cleanupAbandonedCustomerDrafts === 'function') await cleanupAbandonedCustomerDrafts();
        if (typeof cleanupAbandonedSemiFinishedDrafts === 'function') await cleanupAbandonedSemiFinishedDrafts();
        initRealtime();
        refreshFab();
        if (typeof maybeShowWelcome === 'function') maybeShowWelcome();
    } catch (e) {
        // Плохая сеть при фоновом обновлении — не критично, пользователь пока
        // продолжает работать с уже показанными кэшированными данными.
        console.error('[cache] Фоновое обновление после мгновенного восстановления не удалось:', e);
    }
}

// Вызывается из auth.js, когда снимок был мгновенно восстановлен из кэша, но
// реально авторизованный пользователь оказался ДРУГИМ (сменили Google-аккаунт
// на этом же устройстве/браузере) — снимок принадлежит предыдущему аккаунту,
// доверять его currentOrgId/currentEmployee нельзя ни секунды. Полностью
// сбрасываем и грузим всё заново с нуля для реального текущего пользователя —
// без этого действия могли молча уйти в чужую организацию (реальный случай,
// пойман на живом тестировании 15.07.2026).
// handleInstantRestoreWrongAccount() вызывается из auth.js в двух разных
// местах (onAuthStateChange и ручная проверка getSession()), которые могут
// сработать почти одновременно — та же гонка, что уже была починена для
// showAuthedApp() (см. auth.js). Без этой защиты initLogin() запускался
// дважды параллельно, и оба запуска успевали увидеть "сотрудников ещё нет"
// до того, как первый успевал создать владельца — в результате создавались
// два сотрудника-владельца на одну организацию (пойман на org_id=8, 15.07.2026).
let _handleWrongAccountPromise = null;

function handleInstantRestoreWrongAccount() {
    if (_handleWrongAccountPromise) return _handleWrongAccountPromise;
    _handleWrongAccountPromise = _doHandleInstantRestoreWrongAccount()
        .finally(() => { _handleWrongAccountPromise = null; });
    return _handleWrongAccountPromise;
}

async function _doHandleInstantRestoreWrongAccount() {
    clearAppSnapshot();
    _instantRestoreDone = false;
    _snapshotAuthUserId = null;
    orders = []; cancelledOrders = []; customers = []; products = []; ingredients = []; semiFinished = []; employees = [];
    currentOrgId = null; currentOrgName = ''; currentEmployee = null; currentOrgRole = null;
    localStorage.removeItem('currentEmployee');
    document.getElementById('appContent').classList.add('app-locked');
    showLoading();
    const autoSelected = await initLogin();
    if (!autoSelected) hideLoading();
}


// из кэша обнаружила, что сессии реально больше нет (не ошибка сети, а именно
// невалидная/отозванная сессия) — мягко предупреждаем и переводим на экран входа,
// вместо того чтобы молча выкинуть пользователя посреди работы.
async function handleInstantRestoreSessionExpired() {
    await showInfo(t('err_session_expired'));
    clearAppSnapshot();
    _instantRestoreDone = false;
    currentEmployee = null;
    currentOrgRole = null;
    localStorage.removeItem('currentEmployee');
    document.getElementById('appContent').classList.add('app-locked');
    document.getElementById('settingsBtn').classList.add('hidden');
    document.getElementById('statsBtn').classList.add('hidden');
    document.getElementById('inventoryBtn')?.classList.add('hidden');
    showAuthScreen();
}
