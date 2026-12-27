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
  };
}

const en: Messages = {
  common: {
    copy: "Copy",
    copied: "Copied",
    copiedToClipboard: "Copied to clipboard",
    copyError: "Could not copy. Select and copy manually.",
    cancel: "Cancel",
    save: "Save",
    delete: "Delete",
    deleting: "Deleting...",
    close: "Close",
    back: "Back",
    refresh: "Refresh",
    retry: "Try again",
    open: "Open",
    clear: "Clear",
    remove: "Remove",
    noSubject: "(no subject)",
    unknownSender: "Unknown sender",
    unknownDate: "Unknown date",
    today: "Today",
    on: "On",
    off: "Off",
    switchToEnglish: "Switch to English",
    switchToChinese: "切换到中文",
    switchToLight: "Switch to light theme",
    switchToDark: "Switch to dark theme",
  },
  auth: {
    title: "Connect to Temp Mail",
    description:
      "Sign in with your Worker API address and secret to open your mailboxes and admin console.",
    apiUrlLabel: "Worker API address",
    apiUrlPlaceholder: "https://mail.yourdomain.com",
    apiUrlHint: "The base URL of your deployed Temp Mail Worker.",
    apiSecretLabel: "API secret",
    apiSecretPlaceholder: "Enter your API secret",
    showSecret: "Show API secret",
    hideSecret: "Hide API secret",
    connect: "Connect",
    connecting: "Connecting...",
    invalidUrl:
      "Enter a valid HTTP or HTTPS API address, without a query or fragment.",
    missingSecret: "Enter your API secret to connect.",
    unauthorized: "That API secret was not accepted. Check it and try again.",
    networkError:
      "Could not reach your mailbox server. Check the API address and try again.",
    storageNote: "Your credentials are saved only in this browser.",
  },
  topbar: {
    skipToContent: "Skip to content",
    openMenu: "Open mailboxes menu",
    goToMail: "Go to Mail workspace",
    sectionsLabel: "Workspace sections",
    mail: "Mail",
    admin: "Admin",
    compose: "Compose",
    dismissError: "Dismiss error",
  },
  rail: {
    navigationLabel: "Mailboxes navigation",
    foldersLabel: "Folders",
    allMail: "All mail",
    unread: "Unread",
    sent: "Sent",
    mailboxes: "Mailboxes",
    add: "Add",
    close: "Close",
    mailboxNameAria: "Mailbox name or address",
    aliasPlaceholder: "alias (or full email)",
    fullEmailPlaceholder: "name@domain.com",
    labelAria: "Optional label",
    labelPlaceholder: "Label (optional)",
    enterFullHint: "Enter full address with @domain",
    randomAlias: "Generate random mailbox name",
    emptyPrompt:
      "Add a mailbox name to view messages sent to that exact address.",
    pinPrefix: (name) => `Pin ${name}`,
    copyAddress: (address) => `Copy ${address}`,
    removeFromSidebar: (address) => `Remove ${address} from sidebar`,
    removeTitle: "Remove from sidebar",
    autoRefresh: "Auto-refresh (30s)",
    autoRefreshAria: "Auto-refresh every 30 seconds",
    updatedAt: (time) => `Updated ${time}`,
    connecting: "Connecting...",
    manage: "Manage",
    enterNameError: "Enter a mailbox name or email address.",
    enterFullError: "Enter a full email address (name@domain.com).",
    invalidLocalError: "Use letters, digits, dots, hyphens, or underscores.",
    invalidEmailError: "Enter a valid email address.",
    setDomainRandomError:
      "Set a default domain in Admin > Mailboxes or type @domain.com.",
  },
  list: {
    regionLabel: "Message list",
    allMail: "All mail",
    unread: "Unread",
    sent: "Sent",
    estimatedCountTitle: "Estimated count until manual refresh",
    totalCountTitle: "Total matching messages",
    composeFrom: (address) => `Compose from ${address}`,
    composeTitle: "Compose from this mailbox",
    refreshAria: "Refresh messages",
    copyMailboxAddress: "Copy mailbox address",
    mailboxViewLabel: "Mailbox view",
    readStatusLabel: "Read status filter",
    inboxTab: "Inbox",
    unreadTab: "Unread",
    sentTab: "Sent",
    allTab: "All",
    filterAria: "Filter by address",
    filterPlaceholder: "Filter by address...",
    clearFilter: "Clear filter",
    filterButton: "Filter",
    pin: "Pin",
    removeFilter: "Remove address filter",
    from: "From",
    allSenders: "All senders",
    sentAcceptedBanner: "Message accepted by provider.",
    dismissNotice: "Dismiss notice",
    sentStatus: {
      accepted: "Accepted",
      failed: "Failed",
      sending: "Sending",
      unknown: "Unknown",
    },
    fromSender: (sender) => `From ${sender}`,
    loadingAria: "Loading messages",
    sentErrorTitle: "Could not load sent mail",
    sentEmptyTitle: "No sent messages",
    sentEmptyFrom: (address) =>
      `Messages sent from ${address} will appear here.`,
    sentEmptyAll: "Outgoing messages accepted or attempted will appear here.",
    errorTitle: "Could not load messages",
    errorDesc: "Check your server connection and try again.",
    mailboxEmptyTitle: "No messages here yet",
    mailboxEmptyDesc: (address) => `Emails sent to ${address} will appear here.`,
    filteredEmptyTitle: "No matching messages",
    filteredEmptyDesc: "Try clearing your active filters.",
    emptyTitle: "Your inbox is empty",
    emptyDesc: "Incoming emails will show up here.",
    clearFilters: "Clear filters",
    updating: "Updating...",
    loading: "Loading...",
    zeroMessages: "0 messages",
    rangeOf: (start, end, totalText) => `${start}–${end} of ${totalText}`,
    pageOf: (page, pagesText) => `${page} / ${pagesText}`,
    pageNumber: (page) => `Page ${page}`,
    shownCount: (count) => `${count} shown`,
    prevPage: "Previous page",
    nextPage: "Next page",
    prevSentPage: "Previous sent page",
    nextSentPage: "Next sent page",
    codeTitle: "Detected verification code",
  },
  detail: {
    regionLabel: "Message reader",
    loadingMessage: "Loading message...",
    readingPane: "Reading pane",
    messageOf: (index, total) => `Message ${index} of ${total}`,
    openMessage: "Open message",
    reply: "Reply",
    prevMessage: "Previous message",
    nextMessage: "Next message",
    deleteMessage: "Delete message",
    deleteConfirmAria: "Confirm message deletion",
    deleteConfirmText:
      "Delete this message permanently? This cannot be undone.",
    deleteError: "Could not delete this message. Try again.",
    to: "To",
    date: "Date",
    pinMailbox: "Pin mailbox",
    copySender: "Copy sender address",
    copyRecipient: "Copy recipient address",
    verificationCode: "Verification code",
    verificationLink: "Verification link",
    openVerificationLink: "Open verification link",
    copyCode: "Copy code",
    formatLabel: "Message format",
    html: "HTML",
    plainText: "Plain text",
    readSwitchAria: "Mark message read",
    read: "Read",
    unread: "Unread",
    noPlainText:
      "This message has no plain text version. Switch to HTML to read its contents.",
    sandboxedNote: "Sandboxed view. External images and scripts are blocked.",
    plainTextNote: "Plain text view",
    copyId: "Copy ID",
    messageUnavailable: "Message unavailable",
    selectToRead: "Select a message to read",
    selectToReadDesc:
      "Choose any email from the list to inspect its contents, verification codes, and headers.",
    writeMessage: "Write a message",
    iframeTitle: "Email HTML content",
  },
  sentDetail: {
    regionLabel: "Sent message reader",
    sentReader: "Sent reader",
    selectTitle: "Select a sent message",
    selectDesc:
      "Inspect delivery status, provider receipts, and the submitted message body.",
    writeMessage: "Write a message",
    status: {
      accepted: "Accepted by provider",
      failed: "Failed",
      sending: "Sending",
      unknown: "Unconfirmed status",
    },
    from: "From",
    to: "To",
    date: "Date",
    copySender: "Copy sender",
    copyRecipients: "Copy recipients",
    submissionId: "Submission ID",
    providerId: "Provider ID",
    messageId: "Message-ID",
    copySubmissionId: "Copy submission ID",
    copyProviderId: "Copy provider ID",
    copyMessageId: "Copy Message-ID",
    loadError: "Could not load sent message.",
    iframeTitle: "Sent email content",
    bounceDisclaimer:
      "Accepted messages may still bounce. Check provider logs if status is unconfirmed.",
  },
  compose: {
    newRegionAria: "New message composer",
    replyRegionAria: "Reply composer",
    newMessage: "New message",
    reply: "Reply",
    discard: "Discard",
    replyingTo: "Replying to",
    from: "From",
    chooseAddress: "Choose an address",
    allowedSenders: (list) => `Allowed senders: ${list}`,
    to: "To",
    toPlaceholder: "recipient@example.com (separate multiple with commas)",
    subject: "Subject",
    subjectPlaceholder: "Message subject",
    sendSecret: "Send secret",
    sendSecretPlaceholder: "Required for this message",
    message: "Message",
    formatLabel: "Compose format",
    plainText: "Plain text",
    htmlSource: "HTML source",
    bodyPlaceholder: "Write your message...",
    htmlPlaceholder: "<p>Write HTML message...</p>",
    sendMessage: "Send message",
    sending: "Sending...",
    unauthorizedFrom: "Choose an authorized From address.",
    checkSentError: "Check Sent before trying again.",
    noConfirmationError: "No confirmation received. Check Sent before resending.",
  },
  admin: {
    navLabel: "Admin sections",
    outbound: "Outbound mail",
    mailboxes: "Mailboxes",
    connection: "Connection",
    backToMail: "Back to mail",
  },
  outbound: {
    title: "Outbound mail",
    description:
      "Configure delivery providers, sender routing rules, and rate limits stored in D1.",
    reload: "Reload",
    saveChanges: "Save changes",
    saving: "Saving...",
    loadingAria: "Loading settings",
    loadError: "Could not load outbound mail settings.",
    encryptionWarningPrefix: "",
    encryptionWarningSuffix:
      " is not configured on the Worker. Set a secret of at least 16 characters before saving provider credentials.",
    separateSecretPrefix: "Separate ",
    separateSecretMiddle: " is active for ",
    separateSecretSuffix: ".",
    savedNotice: "Outbound mail settings saved.",
    reloadDiscard: "Reload settings (discard edits)",
    general: "General",
    generalDesc:
      "Control whether sending is active and cap outgoing attempts per rolling 60-second window.",
    enabled: "Outbound mail enabled",
    disabled: "Outbound mail disabled",
    enableAria: "Enable outbound mail",
    rateLimit: "Rate limit per 60s",
    providers: "Providers",
    providersDesc:
      "Credentials are encrypted in D1 and never returned to the browser.",
    addProvider: "Add provider",
    noProviders:
      "No providers configured yet. Add SMTP, Resend, Custom HTTPS, or Cloudflare EMAIL to send messages.",
    name: "Name",
    type: "Type",
    smtpHost: "SMTP host",
    port: "Port",
    security: "Security",
    username: "Username",
    httpsEndpoint: "HTTPS endpoint",
    smtpPassword: "SMTP password",
    resendApiKey: "Resend API key",
    bearerToken: "Bearer token",
    cloudflareUnbound: " (unbound)",
    savedKeep: "Saved (leave blank to keep)",
    reenterCredential: "Re-enter credential",
    enterCredentialPlaceholder: "Enter credential for this provider",
    keepCredentialPlaceholder: "Leave blank to keep saved credential",
    showSecret: "Show secret",
    hideSecret: "Hide secret",
    removeProvider: (name) => `Remove provider ${name}`,
    removeProviderTitle: "Remove provider",
    routes: "Sender routes",
    routesDescPrefix: "Exact addresses override ",
    routesDescSuffix: ". Subdomains require separate route entries.",
    addRoute: "Add route",
    noRoutesPrefix: "No sender routes configured. Add a pattern like ",
    noRoutesSuffix: " mapped to a provider.",
    routePatternAria: "Sender address or wildcard domain",
    routePlaceholder: "*@example.com or admin@example.com",
    targetProviderAria: "Target provider",
    selectProvider: "Select provider",
    removeRoute: (pattern) => `Remove route ${pattern}`,
    removeRouteTitle: "Remove route",
    errRateLimit: "Rate limit must be a whole number between 1 and 10000.",
    errProviderName: (name) =>
      `Invalid provider name "${name || "(empty)"}". Use letters, digits, "-" or "_".`,
    errDuplicateProvider: (name) => `Duplicate provider name "${name}".`,
    errMissingCredential: (name) => `Enter a credential for provider "${name}".`,
    errMissingHost: (name) => `Enter an SMTP host for provider "${name}".`,
    errInvalidPort: (name) =>
      `SMTP port for "${name}" must be between 1 and 65535 (excluding port 25).`,
    errMissingUsername: (name) =>
      `Enter an SMTP username for provider "${name}".`,
    errMissingEndpoint: (name) =>
      `Enter an HTTPS endpoint for provider "${name}".`,
    errEmptyRoute: "Sender route pattern cannot be empty.",
    errDuplicateRoute: (pattern) => `Duplicate sender route "${pattern}".`,
    errInvalidRouteProvider: (pattern) =>
      `Choose a valid provider for route "${pattern}".`,
    errNoRoutesWhenEnabled:
      "Add at least one sender route before enabling outbound mail.",
    errSaveFailed: "Could not save outbound mail settings.",
  },
  mailboxesAdmin: {
    title: "Mailboxes",
    description:
      "Configure named mailboxes shown in the Mail sidebar. Pinned mailboxes are stored locally in this browser.",
    defaultDomainTitle: "Default catch-all domain",
    defaultDomainDescPrefix: "Used when adding a short name like ",
    defaultDomainDescMiddle: " without typing ",
    defaultDomainDescSuffix: ".",
    domainLabel: "Domain",
    saveDomain: "Save domain",
    detected: "Detected:",
    useDomain: (domain) => `Use ${domain}`,
    domainCleared: "Default domain cleared.",
    domainSaved: (domain) => `Default domain set to ${domain}.`,
    domainInvalid: "Enter a valid domain name (for example, example.com).",
    addTitle: "Add mailbox",
    addDesc: "Create a named shortcut in the sidebar for any catch-all address.",
    addrLabel: "Name or address",
    addrPlaceholderWithDomain: (domain) => `shop (or shop@${domain})`,
    addrPlaceholderEmpty: "shop@example.com",
    randomAddress: "Generate random address",
    displayLabel: "Display label (optional)",
    displayLabelPlaceholder: "Shopping, GitHub, Billing...",
    addButton: "Add mailbox",
    errEmptyAddr: "Enter a mailbox name or full email address.",
    errNeedDomain: "Set a default domain above or enter name@domain.com.",
    errInvalidLocal: "Use letters, digits, dots, hyphens, or underscores.",
    errInvalidEmail: "Enter a valid email address.",
    errNeedDomainRandom:
      "Set a default domain first to generate a full address.",
    savedTitle: "Saved mailboxes",
    savedCount: (count) =>
      `${count} ${count === 1 ? "mailbox" : "mailboxes"} pinned to the sidebar.`,
    savedEmpty:
      "No mailboxes pinned yet. Add one above or pin an address directly from the Mail view.",
    editLabelAria: (address) => `Edit label for ${address}`,
    editLabelPlaceholder: (fallback) => `Label (defaults to "${fallback}")`,
    rename: "Rename",
    removeMailboxAria: (address) => `Remove ${address}`,
    removeMailboxTitle: "Remove mailbox",
    discoveredTitle: "Discovered in recent inbox",
    discoveredDesc:
      "Addresses received recently that are not pinned to the sidebar yet.",
    addToSidebar: "Add to sidebar",
  },
  connection: {
    title: "Connection",
    description:
      "Inspect your connected Worker endpoint and manage browser-level preferences.",
    serverEndpoint: "Server endpoint",
    serverEndpointDesc:
      "Your API secret stays only in this browser and is sent via the Authorization header.",
    host: "Host",
    hostDesc: "Connected Worker hostname",
    apiBaseUrl: "API base URL",
    apiBaseUrlDesc: "Used for inbox, sent history, and admin settings",
    copyApiUrl: "Copy API URL",
    outboundMail: "Outbound mail",
    outboundMailDesc: "Current sending capability on this Worker",
    checking: "Checking...",
    outboundLoadError: "Could not load sending status",
    outboundEnabled: (count) =>
      `Enabled (${count} sender ${count === 1 ? "route" : "routes"})`,
    outboundDisabled: "Disabled",
    configure: "Configure",
    preferences: "Preferences",
    preferencesDesc: "Customize how this workspace looks and refreshes mail.",
    language: "Language",
    languageDesc: "Choose the display language (defaults to system)",
    languageGroupAria: "Language preference",
    appearance: "Appearance",
    appearanceDesc: "Choose light or dark color scheme",
    themeGroupAria: "Theme preference",
    light: "Light",
    dark: "Dark",
    autoRefresh: "Auto-refresh inbox",
    autoRefreshDesc: "Poll page 1 every 30 seconds while this tab is visible",
    autoRefreshAria: "Auto-refresh inbox every 30 seconds",
    session: "Session",
    sessionDesc:
      "Disconnect removes the saved API address and secret from this browser. Pinned mailbox shortcuts are kept for when you reconnect.",
    disconnectConfirmAria: "Confirm disconnect",
    disconnectConfirmPrefix: "Disconnect from ",
    disconnectConfirmSuffix:
      "? Your saved API secret will be removed from this browser.",
    disconnectServer: "Disconnect server",
    disconnect: "Disconnect",
  },
  errors: {
    generic: "Something went wrong. Please try again.",
    notFound:
      "This message is no longer available. Refresh your inbox to update the list.",
    serverStatus: (status) =>
      `The server could not complete this request (${status}). Please try again.`,
    sessionExpired:
      "Your connection has expired or the API secret is incorrect. Please reconnect.",
    sentUnavailable:
      "Sent history is not available on this Worker. Upgrade the Worker and apply its migrations.",
    sentLoadFailed: "Could not load sent messages.",
    settingsNotFound:
      "Outbound settings API not found. Deploy the latest Worker first.",
    invalidMailboxEmail:
      "Enter a valid email address (for example, shop@domain.com).",
    duplicateMailbox: "That mailbox is already saved.",
    mailboxNotFound: "Mailbox not found.",
  },
};

const zh: Messages = {
  common: {
    copy: "复制",
    copied: "已复制",
    copiedToClipboard: "已复制到剪贴板",
    copyError: "无法复制，请手动选择并复制。",
    cancel: "取消",
    save: "保存",
    delete: "删除",
    deleting: "删除中...",
    close: "关闭",
    back: "返回",
    refresh: "刷新",
    retry: "重试",
    open: "打开",
    clear: "清除",
    remove: "移除",
    noSubject: "（无主题）",
    unknownSender: "未知发件人",
    unknownDate: "未知日期",
    today: "今天",
    on: "开",
    off: "关",
    switchToEnglish: "Switch to English",
    switchToChinese: "切换到中文",
    switchToLight: "切换到浅色模式",
    switchToDark: "切换到深色模式",
  },
  auth: {
    title: "连接 Temp Mail",
    description: "输入你的 Worker API 地址和密钥，进入邮箱与管理后台。",
    apiUrlLabel: "Worker API 地址",
    apiUrlPlaceholder: "https://mail.yourdomain.com",
    apiUrlHint: "已部署的 Temp Mail Worker 基础 URL。",
    apiSecretLabel: "API 密钥",
    apiSecretPlaceholder: "输入你的 API 密钥",
    showSecret: "显示 API 密钥",
    hideSecret: "隐藏 API 密钥",
    connect: "连接",
    connecting: "连接中...",
    invalidUrl: "请输入有效的 HTTP 或 HTTPS 地址（不要包含查询参数或 # 片段）。",
    missingSecret: "请输入 API 密钥。",
    unauthorized: "API 密钥验证未通过，请检查后重试。",
    networkError: "无法连接到邮箱服务器，请检查 API 地址和网络后重试。",
    storageNote: "连接凭据仅保存在当前浏览器中。",
  },
  topbar: {
    skipToContent: "跳至主要内容",
    openMenu: "打开邮箱菜单",
    goToMail: "返回邮箱工作区",
    sectionsLabel: "工作区切换",
    mail: "邮箱",
    admin: "管理",
    compose: "写信",
    dismissError: "关闭提示",
  },
  rail: {
    navigationLabel: "邮箱导航",
    foldersLabel: "文件夹",
    allMail: "全部邮件",
    unread: "未读",
    sent: "已发送",
    mailboxes: "常用邮箱",
    add: "添加",
    close: "收起",
    mailboxNameAria: "邮箱名或完整地址",
    aliasPlaceholder: "前缀（或完整邮箱）",
    fullEmailPlaceholder: "name@domain.com",
    labelAria: "备注名称（可选）",
    labelPlaceholder: "备注名称（可选）",
    enterFullHint: "请输入带 @域名 的完整邮箱",
    randomAlias: "随机生成邮箱前缀",
    emptyPrompt: "添加几个常用邮箱名，点击即可查看对应地址的邮件。",
    pinPrefix: (name) => `固定 ${name}`,
    copyAddress: (address) => `复制 ${address}`,
    removeFromSidebar: (address) => `从侧栏移除 ${address}`,
    removeTitle: "从侧栏移除",
    autoRefresh: "自动刷新 (30s)",
    autoRefreshAria: "每 30 秒自动刷新",
    updatedAt: (time) => `更新于 ${time}`,
    connecting: "连接中...",
    manage: "管理",
    enterNameError: "请输入邮箱前缀或完整地址。",
    enterFullError: "请输入完整邮箱地址（name@domain.com）。",
    invalidLocalError: "仅支持字母、数字、点、短横线或下划线。",
    invalidEmailError: "请输入有效的邮箱地址。",
    setDomainRandomError: "请先在「管理 → 邮箱」中设置默认域名，或直接输入 @域名。",
  },
  list: {
    regionLabel: "邮件列表",
    allMail: "全部邮件",
    unread: "未读",
    sent: "已发送",
    estimatedCountTitle: "手动刷新前为估算数量",
    totalCountTitle: "匹配邮件总数",
    composeFrom: (address) => `使用 ${address} 写信`,
    composeTitle: "使用此邮箱发信",
    refreshAria: "刷新邮件",
    copyMailboxAddress: "复制邮箱地址",
    mailboxViewLabel: "邮箱视图",
    readStatusLabel: "已读状态筛选",
    inboxTab: "收件",
    unreadTab: "未读",
    sentTab: "已发",
    allTab: "全部",
    filterAria: "按地址筛选",
    filterPlaceholder: "按地址筛选...",
    clearFilter: "清除筛选",
    filterButton: "筛选",
    pin: "固定",
    removeFilter: "移除地址筛选",
    from: "发件人",
    allSenders: "全部发件地址",
    sentAcceptedBanner: "服务商已接收该邮件。",
    dismissNotice: "关闭提示",
    sentStatus: {
      accepted: "已接收",
      failed: "失败",
      sending: "发送中",
      unknown: "未知",
    },
    fromSender: (sender) => `发自 ${sender}`,
    loadingAria: "正在加载邮件",
    sentErrorTitle: "无法加载发送记录",
    sentEmptyTitle: "暂无已发送邮件",
    sentEmptyFrom: (address) => `从 ${address} 发出的邮件会显示在这里。`,
    sentEmptyAll: "已提交或尝试发送的邮件会显示在这里。",
    errorTitle: "无法加载邮件",
    errorDesc: "请检查服务器连接后重试。",
    mailboxEmptyTitle: "暂时没有邮件",
    mailboxEmptyDesc: (address) => `发送到 ${address} 的邮件会显示在这里。`,
    filteredEmptyTitle: "没有匹配的邮件",
    filteredEmptyDesc: "请尝试清除当前筛选条件。",
    emptyTitle: "收件箱为空",
    emptyDesc: "新收到的邮件会出现在这里。",
    clearFilters: "清除筛选",
    updating: "更新中...",
    loading: "加载中...",
    zeroMessages: "0 封邮件",
    rangeOf: (start, end, totalText) => `第 ${start}–${end} 封，共 ${totalText}`,
    pageOf: (page, pagesText) => `${page} / ${pagesText}`,
    pageNumber: (page) => `第 ${page} 页`,
    shownCount: (count) => `显示 ${count} 条`,
    prevPage: "上一页",
    nextPage: "下一页",
    prevSentPage: "上一页发送记录",
    nextSentPage: "下一页发送记录",
    codeTitle: "识别到的验证码",
  },
  detail: {
    regionLabel: "邮件阅读器",
    loadingMessage: "正在加载邮件...",
    readingPane: "阅读面板",
    messageOf: (index, total) => `第 ${index} / ${total} 封`,
    openMessage: "当前邮件",
    reply: "回复",
    prevMessage: "上一封",
    nextMessage: "下一封",
    deleteMessage: "删除邮件",
    deleteConfirmAria: "确认删除邮件",
    deleteConfirmText: "确定永久删除这封邮件？删除后无法恢复。",
    deleteError: "删除失败，请重试。",
    to: "收件人",
    date: "时间",
    pinMailbox: "固定到侧栏",
    copySender: "复制发件人地址",
    copyRecipient: "复制收件人地址",
    verificationCode: "验证码",
    verificationLink: "验证链接",
    openVerificationLink: "打开验证链接",
    copyCode: "复制验证码",
    formatLabel: "正文格式",
    html: "HTML",
    plainText: "纯文本",
    readSwitchAria: "标记为已读",
    read: "已读",
    unread: "未读",
    noPlainText: "此邮件没有纯文本内容，请切换到 HTML 查看。",
    sandboxedNote: "沙盒安全视图，已拦截外部图片和脚本。",
    plainTextNote: "纯文本视图",
    copyId: "复制 ID",
    messageUnavailable: "无法打开邮件",
    selectToRead: "选择一封邮件查看",
    selectToReadDesc: "点击左侧列表中的任意邮件，查看正文、验证码与邮件头信息。",
    writeMessage: "写新邮件",
    iframeTitle: "邮件 HTML 正文",
  },
  sentDetail: {
    regionLabel: "已发送邮件详情",
    sentReader: "已发送详情",
    selectTitle: "选择一封已发送邮件",
    selectDesc: "查看投递状态、服务商回执及提交的邮件正文。",
    writeMessage: "写新邮件",
    status: {
      accepted: "服务商已接收",
      failed: "发送失败",
      sending: "发送中",
      unknown: "状态未确认",
    },
    from: "发件人",
    to: "收件人",
    date: "时间",
    copySender: "复制发件人",
    copyRecipients: "复制收件人",
    submissionId: "提交 ID",
    providerId: "服务商 ID",
    messageId: "Message-ID",
    copySubmissionId: "复制提交 ID",
    copyProviderId: "复制服务商 ID",
    copyMessageId: "复制 Message-ID",
    loadError: "无法加载发送详情。",
    iframeTitle: "已发送 HTML 正文",
    bounceDisclaimer: "已接收不代表最终送达，若状态未知请核对服务商日志。",
  },
  compose: {
    newRegionAria: "撰写新邮件",
    replyRegionAria: "回复邮件",
    newMessage: "写信",
    reply: "回复",
    discard: "丢弃",
    replyingTo: "回复",
    from: "发件人",
    chooseAddress: "选择发件地址",
    allowedSenders: (list) => `可用发件规则：${list}`,
    to: "收件人",
    toPlaceholder: "recipient@example.com（多个地址用逗号分隔）",
    subject: "主题",
    subjectPlaceholder: "输入邮件主题",
    sendSecret: "发信密钥",
    sendSecretPlaceholder: "本次发信需要独立密钥",
    message: "正文",
    formatLabel: "正文格式",
    plainText: "纯文本",
    htmlSource: "HTML 源码",
    bodyPlaceholder: "输入邮件正文...",
    htmlPlaceholder: "<p>输入 HTML 正文...</p>",
    sendMessage: "发送邮件",
    sending: "发送中...",
    unauthorizedFrom: "请选择已授权的发件地址。",
    checkSentError: "请先查看「已发送」确认状态后再重试。",
    noConfirmationError: "未收到服务器确认，请先检查「已发送」避免重复发送。",
  },
  admin: {
    navLabel: "管理功能",
    outbound: "发信配置",
    mailboxes: "邮箱管理",
    connection: "连接与偏好",
    backToMail: "返回邮箱",
  },
  outbound: {
    title: "发信配置",
    description: "管理存储在 D1 中的发信服务商、发件人路由规则与频率限制。",
    reload: "重新加载",
    saveChanges: "保存更改",
    saving: "保存中...",
    loadingAria: "正在加载配置",
    loadError: "无法加载发信配置。",
    encryptionWarningPrefix: "Worker 未配置 ",
    encryptionWarningSuffix: "（至少 16 位密钥），配置后才能保存服务商凭据。",
    separateSecretPrefix: "当前已启用独立 ",
    separateSecretMiddle: " 用于保护 ",
    separateSecretSuffix: " 接口。",
    savedNotice: "发信配置已保存。",
    reloadDiscard: "重新加载（放弃当前修改）",
    general: "基础设置",
    generalDesc: "控制是否开启发信能力，以及每 60 秒滚动窗口的最大发信次数。",
    enabled: "已开启发信",
    disabled: "已关闭发信",
    enableAria: "开启发信",
    rateLimit: "每 60 秒上限",
    providers: "发信服务商",
    providersDesc: "所有凭据均经加密存储在 D1 中，不会明文返回给浏览器。",
    addProvider: "添加服务商",
    noProviders: "尚未配置服务商。添加 SMTP、Resend、自定义 HTTPS 或 Cloudflare EMAIL 后即可发信。",
    name: "名称",
    type: "类型",
    smtpHost: "SMTP 主机",
    port: "端口",
    security: "加密方式",
    username: "用户名",
    httpsEndpoint: "HTTPS 接口地址",
    smtpPassword: "SMTP 密码",
    resendApiKey: "Resend API 密钥",
    bearerToken: "Bearer Token",
    cloudflareUnbound: "（未绑定）",
    savedKeep: "已保存（留空保留）",
    reenterCredential: "请重新输入凭据",
    enterCredentialPlaceholder: "输入此服务商的密钥或密码",
    keepCredentialPlaceholder: "留空以保留已保存的凭据",
    showSecret: "显示密钥",
    hideSecret: "隐藏密钥",
    removeProvider: (name) => `移除服务商 ${name}`,
    removeProviderTitle: "移除服务商",
    routes: "发件人路由",
    routesDescPrefix: "精确地址优先级高于 ",
    routesDescSuffix: "；子域名需单独配置规则。",
    addRoute: "添加路由",
    noRoutesPrefix: "尚未配置发件路由，请添加类似 ",
    noRoutesSuffix: " 的规则并关联服务商。",
    routePatternAria: "发件人地址或通配域名",
    routePlaceholder: "*@example.com 或 admin@example.com",
    targetProviderAria: "目标服务商",
    selectProvider: "选择服务商",
    removeRoute: (pattern) => `移除路由 ${pattern}`,
    removeRouteTitle: "移除路由",
    errRateLimit: "频率上限必须是 1 到 10000 之间的整数。",
    errProviderName: (name) =>
      `服务商名称「${name || "（空）"}」无效，仅支持字母、数字、- 和 _。`,
    errDuplicateProvider: (name) => `服务商名称「${name}」重复。`,
    errMissingCredential: (name) => `请填写服务商「${name}」的凭据。`,
    errMissingHost: (name) => `请填写服务商「${name}」的 SMTP 主机。`,
    errInvalidPort: (name) =>
      `服务商「${name}」的 SMTP 端口必须在 1–65535 之间（不支持 25 端口）。`,
    errMissingUsername: (name) => `请填写服务商「${name}」的 SMTP 用户名。`,
    errMissingEndpoint: (name) => `请填写服务商「${name}」的 HTTPS 地址。`,
    errEmptyRoute: "发件人路由规则不能为空。",
    errDuplicateRoute: (pattern) => `发件人路由「${pattern}」重复。`,
    errInvalidRouteProvider: (pattern) =>
      `请为路由「${pattern}」选择有效的服务商。`,
    errNoRoutesWhenEnabled: "开启发信前请至少添加一条发件人路由。",
    errSaveFailed: "保存发信配置失败。",
  },
  mailboxesAdmin: {
    title: "邮箱管理",
    description: "配置显示在邮箱左侧栏中的常用地址，数据仅保存在当前浏览器。",
    defaultDomainTitle: "默认通配域名",
    defaultDomainDescPrefix: "快速添加短前缀（如 ",
    defaultDomainDescMiddle: "）时自动补全 ",
    defaultDomainDescSuffix: "。",
    domainLabel: "域名",
    saveDomain: "保存域名",
    detected: "检测到：",
    useDomain: (domain) => `使用 ${domain}`,
    domainCleared: "已清除默认域名。",
    domainSaved: (domain) => `默认域名已设为 ${domain}。`,
    domainInvalid: "请输入有效的域名（例如 example.com）。",
    addTitle: "添加常用邮箱",
    addDesc: "为任意通配地址创建侧栏快捷入口。",
    addrLabel: "前缀或完整地址",
    addrPlaceholderWithDomain: (domain) => `shop（或 shop@${domain}）`,
    addrPlaceholderEmpty: "shop@example.com",
    randomAddress: "随机生成地址",
    displayLabel: "备注名称（可选）",
    displayLabelPlaceholder: "购物、GitHub、账单...",
    addButton: "添加邮箱",
    errEmptyAddr: "请输入邮箱前缀或完整地址。",
    errNeedDomain: "请先在上方设置默认域名，或输入 name@domain.com。",
    errInvalidLocal: "仅支持字母、数字、点、短横线或下划线。",
    errInvalidEmail: "请输入有效的邮箱地址。",
    errNeedDomainRandom: "请先设置默认域名再生成随机地址。",
    savedTitle: "已保存邮箱",
    savedCount: (count) => `已固定 ${count} 个邮箱到左侧栏。`,
    savedEmpty: "还没有固定邮箱。可在上方添加，或在邮箱列表中点击「固定」。",
    editLabelAria: (address) => `编辑 ${address} 的备注`,
    editLabelPlaceholder: (fallback) => `备注（默认显示「${fallback}」）`,
    rename: "重命名",
    removeMailboxAria: (address) => `移除 ${address}`,
    removeMailboxTitle: "移除邮箱",
    discoveredTitle: "近期收件中发现的地址",
    discoveredDesc: "以下地址近期收到过邮件，尚未固定到左侧栏。",
    addToSidebar: "添加到侧栏",
  },
  connection: {
    title: "连接与偏好",
    description: "查看当前连接的 Worker 信息，并调整浏览器本地偏好设置。",
    serverEndpoint: "服务器连接",
    serverEndpointDesc: "API 密钥仅保存在当前浏览器，通过 Authorization 请求头发送。",
    host: "主机名",
    hostDesc: "当前连接的 Worker 域名",
    apiBaseUrl: "API 地址",
    apiBaseUrlDesc: "用于收件箱、已发送记录和管理后台接口",
    copyApiUrl: "复制 API 地址",
    outboundMail: "发信状态",
    outboundMailDesc: "当前 Worker 的发信能力",
    checking: "检测中...",
    outboundLoadError: "无法获取发信状态",
    outboundEnabled: (count) => `已开启（${count} 条发件路由）`,
    outboundDisabled: "未开启",
    configure: "去配置",
    preferences: "偏好设置",
    preferencesDesc: "自定义界面语言、外观主题与自动刷新。",
    language: "界面语言",
    languageDesc: "默认跟随系统语言，可在此手动切换",
    languageGroupAria: "语言设置",
    appearance: "外观主题",
    appearanceDesc: "选择浅色或深色界面风格",
    themeGroupAria: "主题设置",
    light: "浅色",
    dark: "深色",
    autoRefresh: "自动刷新收件箱",
    autoRefreshDesc: "页面可见时每 30 秒刷新一次第 1 页",
    autoRefreshAria: "每 30 秒自动刷新收件箱",
    session: "会话管理",
    sessionDesc: "断开后会清除浏览器中保存的 API 地址与密钥，常用邮箱快捷方式会保留。",
    disconnectConfirmAria: "确认断开连接",
    disconnectConfirmPrefix: "确定断开与 ",
    disconnectConfirmSuffix: " 的连接？浏览器中保存的 API 密钥将被清除。",
    disconnectServer: "断开连接",
    disconnect: "确认断开",
  },
  errors: {
    generic: "发生未知错误，请重试。",
    notFound: "该邮件已不存在，请刷新收件箱更新列表。",
    serverStatus: (status) => `服务器无法完成请求（${status}），请重试。`,
    sessionExpired: "连接已失效或 API 密钥错误，请重新连接。",
    sentUnavailable: "当前 Worker 尚未启用发送记录，请升级后端并执行迁移脚本。",
    sentLoadFailed: "无法加载发送记录。",
    settingsNotFound: "未找到发信配置接口，请先部署最新版 Worker。",
    invalidMailboxEmail: "请输入有效的邮箱地址（例如 shop@domain.com）。",
    duplicateMailbox: "该邮箱已存在。",
    mailboxNotFound: "未找到该邮箱。",
  },
};

const dictionaries: Record<Locale, Messages> = { en, zh };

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

export function getMessages(locale: Locale = getLocale()): Messages {
  return dictionaries[locale];
}

function snapshot(): Locale {
  return getLocale();
}

function subscribe(callback: () => void) {
  const sync = () => {
    applyLocale(preferredLocale());
    callback();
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
    try {
      localStorage.setItem(storageKey, next);
    } catch {
      /* Language switching still works without storage. */
    }
    applyLocale(next);
    window.dispatchEvent(new Event(eventName));
  };

  const toggleLocale = () => setLocale(locale === "zh" ? "en" : "zh");

  return {
    locale,
    setLocale,
    toggleLocale,
    t: dictionaries[locale],
  };
}
