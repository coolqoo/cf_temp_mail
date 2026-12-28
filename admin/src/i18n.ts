import { useSyncExternalStore } from "react";

export type Locale = "zh" | "en";

const storageKey = "tm_lang";
const eventName = "temp-mail-lang-change";

export interface Messages {
  common: {
    copy: string;
    copied: string;
    copiedToClipboard: string;
    copyError: string;
    cancel: string;
    save: string;
    delete: string;
    deleting: string;
    close: string;
    back: string;
    refresh: string;
    retry: string;
    reload: string;
    loading: string;
    open: string;
    clear: string;
    remove: string;
    noSubject: string;
    unknownSender: string;
    unknownDate: string;
    today: string;
    on: string;
    off: string;
    switchToEnglish: string;
    switchToChinese: string;
    switchToLight: string;
    switchToDark: string;
  };
  auth: {
    title: string;
    description: string;
    apiUrlLabel: string;
    apiUrlPlaceholder: string;
    apiUrlHint: string;
    apiSecretLabel: string;
    apiSecretPlaceholder: string;
    showSecret: string;
    hideSecret: string;
    connect: string;
    connecting: string;
    invalidUrl: string;
    missingSecret: string;
    unauthorized: string;
    networkError: string;
    storageNote: string;
  };
  topbar: {
    skipToContent: string;
    openMenu: string;
    goToMail: string;
    sectionsLabel: string;
    mail: string;
    admin: string;
    compose: string;
    dismissError: string;
  };
  rail: {
    navigationLabel: string;
    foldersLabel: string;
    allMail: string;
    unread: string;
    sent: string;
    mailboxes: string;
    add: string;
    close: string;
    mailboxNameAria: string;
    aliasPlaceholder: string;
    fullEmailPlaceholder: string;
    labelAria: string;
    labelPlaceholder: string;
    enterFullHint: string;
    randomAlias: string;
    emptyPrompt: string;
    pinPrefix: (name: string) => string;
    copyAddress: (address: string) => string;
    removeFromSidebar: (address: string) => string;
    removeTitle: string;
    autoRefresh: string;
    autoRefreshAria: string;
    updatedAt: (time: string) => string;
    connecting: string;
    manage: string;
    enterNameError: string;
    enterFullError: string;
    invalidLocalError: string;
    invalidEmailError: string;
    setDomainRandomError: string;
  };
  list: {
    regionLabel: string;
    allMail: string;
    unread: string;
    sent: string;
    estimatedCountTitle: string;
    totalCountTitle: string;
    composeFrom: (address: string) => string;
    composeTitle: string;
    refreshAria: string;
    copyMailboxAddress: string;
    mailboxViewLabel: string;
    readStatusLabel: string;
    inboxTab: string;
    unreadTab: string;
    sentTab: string;
    allTab: string;
    filterAria: string;
    filterPlaceholder: string;
    clearFilter: string;
    filterButton: string;
    pin: string;
    removeFilter: string;
    from: string;
    allSenders: string;
    sentAcceptedBanner: string;
    dismissNotice: string;
    sentStatus: {
      accepted: string;
      failed: string;
      sending: string;
      unknown: string;
    };
    fromSender: (sender: string) => string;
    loadingAria: string;
    sentErrorTitle: string;
    sentEmptyTitle: string;
    sentEmptyFrom: (address: string) => string;
    sentEmptyAll: string;
    errorTitle: string;
    errorDesc: string;
    mailboxEmptyTitle: string;
    mailboxEmptyDesc: (address: string) => string;
    filteredEmptyTitle: string;
    filteredEmptyDesc: string;
    emptyTitle: string;
    emptyDesc: string;
    clearFilters: string;
    updating: string;
    loading: string;
    zeroMessages: string;
    rangeOf: (start: number, end: number, totalText: string) => string;
    pageOf: (page: number, pagesText: string) => string;
    pageNumber: (page: number) => string;
    shownCount: (count: number) => string;
    prevPage: string;
    nextPage: string;
    prevSentPage: string;
    nextSentPage: string;
    codeTitle: string;
  };
  detail: {
    regionLabel: string;
    loadingMessage: string;
    readingPane: string;
    messageOf: (index: number, total: number) => string;
    openMessage: string;
    reply: string;
    prevMessage: string;
    nextMessage: string;
    deleteMessage: string;
    deleteConfirmAria: string;
    deleteConfirmText: string;
    deleteError: string;
    to: string;
    date: string;
    pinMailbox: string;
    copySender: string;
    copyRecipient: string;
    verificationCode: string;
    verificationLink: string;
    openVerificationLink: string;
    copyCode: string;
    formatLabel: string;
    html: string;
    plainText: string;
    readSwitchAria: string;
    read: string;
    unread: string;
    noPlainText: string;
    sandboxedNote: string;
    plainTextNote: string;
    copyId: string;
    messageUnavailable: string;
    selectToRead: string;
    selectToReadDesc: string;
    writeMessage: string;
    iframeTitle: string;
  };
  sentDetail: {
    regionLabel: string;
    sentReader: string;
    selectTitle: string;
    selectDesc: string;
    writeMessage: string;
    status: {
      accepted: string;
      failed: string;
      sending: string;
      unknown: string;
    };
    from: string;
    to: string;
    date: string;
    copySender: string;
    copyRecipients: string;
    submissionId: string;
    providerId: string;
    messageId: string;
    copySubmissionId: string;
    copyProviderId: string;
    copyMessageId: string;
    loadError: string;
    iframeTitle: string;
    bounceDisclaimer: string;
  };
  compose: {
    newRegionAria: string;
    replyRegionAria: string;
    newMessage: string;
    reply: string;
    discard: string;
    replyingTo: string;
    from: string;
    chooseAddress: string;
    allowedSenders: (list: string) => string;
    to: string;
    toPlaceholder: string;
    subject: string;
    subjectPlaceholder: string;
    sendSecret: string;
    sendSecretPlaceholder: string;
    message: string;
    formatLabel: string;
    plainText: string;
    htmlSource: string;
    bodyPlaceholder: string;
    htmlPlaceholder: string;
    sendMessage: string;
    sending: string;
    unauthorizedFrom: string;
    checkSentError: string;
    noConfirmationError: string;
  };
  admin: {
    navLabel: string;
    outbound: string;
    mailboxes: string;
    connection: string;
    backToMail: string;
  };
  outbound: {
    title: string;
    description: string;
    reload: string;
    saveChanges: string;
    saving: string;
    loadingAria: string;
    loadError: string;
    encryptionWarningPrefix: string;
    encryptionWarningSuffix: string;
    separateSecretPrefix: string;
    separateSecretMiddle: string;
    separateSecretSuffix: string;
    savedNotice: string;
    reloadDiscard: string;
    general: string;
    generalDesc: string;
    enabled: string;
    disabled: string;
    enableAria: string;
    rateLimit: string;
    providers: string;
    providersDesc: string;
    addProvider: string;
    noProviders: string;
    name: string;
    type: string;
    smtpHost: string;
    port: string;
    security: string;
    username: string;
    httpsEndpoint: string;
    smtpPassword: string;
    resendApiKey: string;
    bearerToken: string;
    cloudflareUnbound: string;
    savedKeep: string;
    reenterCredential: string;
    enterCredentialPlaceholder: string;
    keepCredentialPlaceholder: string;
    showSecret: string;
    hideSecret: string;
    removeProvider: (name: string) => string;
    removeProviderTitle: string;
    routes: string;
    routesDescPrefix: string;
    routesDescSuffix: string;
    addRoute: string;
    noRoutesPrefix: string;
    noRoutesSuffix: string;
    routePatternAria: string;
    routePlaceholder: string;
    targetProviderAria: string;
    selectProvider: string;
    removeRoute: (pattern: string) => string;
    removeRouteTitle: string;
    errRateLimit: string;
    errProviderName: (name: string) => string;
    errDuplicateProvider: (name: string) => string;
    errMissingCredential: (name: string) => string;
    errMissingHost: (name: string) => string;
    errInvalidPort: (name: string) => string;
    errMissingUsername: (name: string) => string;
    errMissingEndpoint: (name: string) => string;
    errEmptyRoute: string;
    errDuplicateRoute: (pattern: string) => string;
    errInvalidRouteProvider: (pattern: string) => string;
    errNoRoutesWhenEnabled: string;
    errSaveFailed: string;
  };
  mailboxesAdmin: {
    title: string;
    description: string;
    defaultDomainTitle: string;
    defaultDomainDescPrefix: string;
    defaultDomainDescMiddle: string;
    defaultDomainDescSuffix: string;
    domainLabel: string;
    saveDomain: string;
    detected: string;
    useDomain: (domain: string) => string;
    domainCleared: string;
    domainSaved: (domain: string) => string;
    domainInvalid: string;
    addTitle: string;
    addDesc: string;
    addrLabel: string;
    addrPlaceholderWithDomain: (domain: string) => string;
    addrPlaceholderEmpty: string;
    randomAddress: string;
    displayLabel: string;
    displayLabelPlaceholder: string;
    addButton: string;
    errEmptyAddr: string;
    errNeedDomain: string;
    errInvalidLocal: string;
    errInvalidEmail: string;
    errNeedDomainRandom: string;
    savedTitle: string;
    savedCount: (count: number) => string;
    savedEmpty: string;
    editLabelAria: (address: string) => string;
    editLabelPlaceholder: (fallback: string) => string;
    rename: string;
    removeMailboxAria: (address: string) => string;
    removeMailboxTitle: string;
    discoveredTitle: string;
    discoveredDesc: string;
    addToSidebar: string;
  };
  connection: {
    title: string;
    description: string;
    serverEndpoint: string;
    serverEndpointDesc: string;
    host: string;
    hostDesc: string;
    apiBaseUrl: string;
    apiBaseUrlDesc: string;
    copyApiUrl: string;
    outboundMail: string;
    outboundMailDesc: string;
    checking: string;
    outboundLoadError: string;
    outboundEnabled: (count: number) => string;
    outboundDisabled: string;
    configure: string;
    preferences: string;
    preferencesDesc: string;
    language: string;
    languageDesc: string;
    languageGroupAria: string;
    appearance: string;
    appearanceDesc: string;
    themeGroupAria: string;
    light: string;
    dark: string;
    autoRefresh: string;
    autoRefreshDesc: string;
    autoRefreshAria: string;
    session: string;
    sessionDesc: string;
    disconnectConfirmAria: string;
    disconnectConfirmPrefix: string;
    disconnectConfirmSuffix: string;
    disconnectServer: string;
    disconnect: string;
  };
  errors: {
    generic: string;
    notFound: string;
    serverStatus: (status: number) => string;
    sessionExpired: string;
    sentUnavailable: string;
    sentLoadFailed: string;
    settingsNotFound: string;
    invalidMailboxEmail: string;
    duplicateMailbox: string;
    mailboxNotFound: string;
    viewLoadFailed: string;
  };
}

const loadedDictionaries: Partial<Record<Locale, Messages>> = {};
const pendingLoads: Partial<Record<Locale, Promise<Messages>>> = {};
let activeLoadedLocale: Locale | null = null;
let switchRequestId = 0;

function detectSystemLocale(): Locale {
  if (typeof navigator === "undefined") return "en";
  const candidate = navigator.languages?.[0] || navigator.language || "en";
  return candidate.toLowerCase().startsWith("zh") ? "zh" : "en";
}

function preferredLocale(): Locale {
  try {
    const stored = localStorage.getItem(storageKey);
    if (stored === "zh" || stored === "en") return stored;
  } catch {
    /* Fall back to browser language. */
  }
  return detectSystemLocale();
}

function applyLocale(locale: Locale) {
  if (typeof document !== "undefined") {
    document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
  }
}

export function getLocale(): Locale {
  if (typeof document !== "undefined") {
    const lang = document.documentElement.lang.toLowerCase();
    if (lang.startsWith("zh")) return "zh";
    if (lang.startsWith("en")) return "en";
  }
  return preferredLocale();
}

export async function loadLocale(locale: Locale): Promise<Messages> {
  const cached = loadedDictionaries[locale];
  if (cached) return cached;

  const inflight = pendingLoads[locale];
  if (inflight) return inflight;

  const promise = (
    locale === "zh"
      ? import("./locales/zh")
      : import("./locales/en")
  )
    .then((mod) => {
      loadedDictionaries[locale] = mod.default;
      if (!activeLoadedLocale) activeLoadedLocale = locale;
      return mod.default;
    })
    .finally(() => {
      delete pendingLoads[locale];
    });

  pendingLoads[locale] = promise;
  return promise;
}

export async function initI18n(): Promise<Locale> {
  const locale = getLocale();
  await loadLocale(locale);
  activeLoadedLocale = locale;
  applyLocale(locale);
  return locale;
}

async function switchLocale(next: Locale): Promise<void> {
  const requestId = ++switchRequestId;
  try {
    await loadLocale(next);
  } catch {
    /* Keep the current locale active if fetching the new dictionary fails. */
    return;
  }
  if (requestId !== switchRequestId) return;
  activeLoadedLocale = next;
  try {
    localStorage.setItem(storageKey, next);
  } catch {
    /* Language switching still works without storage. */
  }
  applyLocale(next);
  window.dispatchEvent(new Event(eventName));
}

export function getMessages(locale: Locale = getLocale()): Messages {
  const dict =
    loadedDictionaries[locale] ??
    (activeLoadedLocale ? loadedDictionaries[activeLoadedLocale] : undefined);
  if (!dict) {
    throw new Error(`Locale dictionary "${locale}" accessed before initI18n()`);
  }
  return dict;
}

function snapshot(): Locale {
  const current = getLocale();
  if (loadedDictionaries[current]) return current;
  return activeLoadedLocale ?? current;
}

function subscribe(callback: () => void) {
  const sync = () => {
    const target = preferredLocale();
    if (loadedDictionaries[target]) {
      activeLoadedLocale = target;
      applyLocale(target);
      callback();
      return;
    }
    void loadLocale(target)
      .then(() => {
        if (preferredLocale() !== target) return;
        activeLoadedLocale = target;
        applyLocale(target);
        callback();
      })
      .catch(() => {
        /* Keep current locale active if fetch fails. */
      });
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === storageKey || event.key === null) sync();
  };
  window.addEventListener(eventName, callback);
  window.addEventListener("storage", onStorage);
  window.addEventListener("languagechange", sync);
  return () => {
    window.removeEventListener(eventName, callback);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("languagechange", sync);
  };
}

export function useI18n() {
  const locale = useSyncExternalStore(subscribe, snapshot);

  const setLocale = (next: Locale) => {
    void switchLocale(next);
  };

  const toggleLocale = () => {
    void switchLocale(locale === "zh" ? "en" : "zh");
  };

  return {
    locale,
    setLocale,
    toggleLocale,
    t: getMessages(locale),
  };
}
