import type { StoredLanguagePreference } from './storage';

export type LanguagePreference = StoredLanguagePreference;
export type ResolvedLanguage = 'pt-BR' | 'en';

export function detectBrowserLanguage(): ResolvedLanguage {
  if (typeof navigator === 'undefined') return 'en';
  const candidates: string[] = [];
  if (Array.isArray(navigator.languages)) {
    candidates.push(...navigator.languages);
  }
  if (typeof navigator.language === 'string' && navigator.language) {
    candidates.push(navigator.language);
  }
  for (const tag of candidates) {
    const normalized = tag.trim().toLowerCase();
    if (!normalized) continue;
    if (normalized === 'pt' || normalized.startsWith('pt-')) {
      return 'pt-BR';
    }
    if (normalized === 'en' || normalized.startsWith('en-')) {
      return 'en';
    }
  }
  return 'en';
}

export function resolveLanguage(pref: LanguagePreference): ResolvedLanguage {
  if (pref === 'pt-BR' || pref === 'en') return pref;
  return detectBrowserLanguage();
}

const EN_MESSAGES = {
  // Common
  'common.loadingWatchbook': 'Loading Watchbook...',
  'common.loadingWatchlist': 'Loading shared watchlist...',
  'common.loadError': 'Could not load watchlist from server.',
  'common.retry': 'Retry',
  'common.save': 'Save',
  'common.saving': 'Saving...',
  'common.cancel': 'Cancel',
  'common.edit': 'Edit',
  'common.delete': 'Delete',
  'common.details': 'Details',
  'common.close': 'Close',
  'common.movie': 'Movie',
  'common.series': 'Series',
  'common.movies': 'Movies',
  'common.all': 'All',
  'common.today': 'Today',
  'common.tomorrow': 'Tomorrow',
  'common.yesterday': 'Yesterday',
  'common.copied': 'Copied',
  'common.copy': 'Copy',
  'common.join': 'Join',
  'common.create': 'Create',
  'common.reset': 'Reset',
  'common.signOut': 'Sign Out',

  // Sync & Nav
  'nav.queue': 'Queue ({count})',
  'nav.library': 'Library',
  'nav.calendar': 'Calendar',
  'nav.diary': 'Diary ({count})',
  'nav.addTitle': 'Add Title',
  'nav.add': 'Add',
  'sync.live': 'Live',
  'sync.syncing': 'Syncing',
  'sync.offline': 'Offline',
  'sync.refreshingDaily': "Checking today's episodes & {country} streaming availability...",

  // Auth
  'auth.tagline': 'Your shared couple watchlist, episode tracker & cinema diary.',
  'auth.signIn': 'Sign In',
  'auth.createAccount': 'Create Account',
  'auth.displayName': 'Display Name',
  'auth.displayNamePlaceholder': 'Alex',
  'auth.email': 'Email',
  'auth.emailPlaceholder': 'you@example.com',
  'auth.password': 'Password',
  'auth.passwordMinHint': 'At least 6 characters',
  'auth.pleaseWait': 'Please wait...',
  'auth.signInSubmit': 'Sign In to Watchbook',
  'auth.createSubmit': 'Create Account',
  'auth.unreachable': 'Unable to reach server. Check your connection or Server URL.',
  'auth.installAppCta': 'Install App / Download Android APK',
  'auth.serverConnection': 'Server Connection ({url})',
  'auth.customServerLabel': 'Custom Backend URL (for mobile / LAN / self-hosted)',
  'auth.serverUpdated': 'Server URL updated',

  // Onboarding
  'onboarding.welcome': 'Welcome, {name}',
  'onboarding.title': 'Set Up Your Shared Watchbook',
  'onboarding.subtitle': 'Create a new couple space or join your partner with an invite code.',
  'onboarding.createSpaceTitle': 'Create Couple Space',
  'onboarding.createSpaceDesc': 'Start a shared queue and generate an invite code for your partner.',
  'onboarding.spaceName': 'Space Name',
  'onboarding.spaceNamePlaceholder': 'Leo & Partner Cinema',
  'onboarding.streamingRegion': 'Streaming Region',
  'onboarding.creating': 'Creating...',
  'onboarding.createSpaceBtn': 'Create Space',
  'onboarding.joinSpaceTitle': 'Join with Invite Code',
  'onboarding.joinSpaceDesc': 'Already have a code from your partner? Paste it below to sync your queues.',
  'onboarding.inviteCode': 'Invite Code',
  'onboarding.inviteCodePlaceholder': 'Enter invite code',
  'onboarding.joining': 'Joining...',
  'onboarding.joinSpaceBtn': 'Join Couple Space',

  // Up Next & Queue
  'upnext.emptyTitle': 'Your Queue is Empty',
  'upnext.emptyDesc': "Search for a movie or series to pick what you're watching next together.",
  'upnext.addBtn': 'Add Movie or Series',
  'upnext.badge': 'Up Next #1',
  'upnext.nextLatestEp': 'Next/Latest Episode: "{title}"',
  'upnext.notePrefix': 'Note: {note}',
  'upnext.notStarted': 'Not started',
  'upnext.watchedCode': 'Watched {code}',
  'upnext.epsSuffix': ' / {count} eps',
  'upnext.nextSeason': 'Next Season',
  'upnext.resetTo': 'Reset to {target}',
  'upnext.notAiredYet': 'Not aired yet',
  'upnext.caughtUpWaiting': 'Caught up · Waiting for {code}',
  'upnext.caughtUp': 'Caught up',
  'upnext.minWatched': '{min} min watched',
  'upnext.findWhereToWatch': 'Find Where to Watch',
  'upnext.watchEpAndNext': 'Watch Ep & Next',
  'upnext.rotateToNext': 'Rotate to Next',
  'upnext.finishSeries': 'Finish Series',
  'upnext.completeAndAdvance': 'Complete & Advance',
  'queue.title': 'Watch Queue ({count})',
  'queue.reorderHint': 'Drag handle or arrows to reorder',
  'queue.active': 'Active',
  'queue.caughtUpShort': '(Caught up)',

  // Discover Library
  'discover.title': 'Full Library & Discovery',
  'discover.subtitle': 'Browse movies & series with niche filters, synopses, and trailers — add anything to your shared queue.',
  'discover.filters': 'Filters',
  'discover.searchPlaceholder': 'Search titles, franchises, or leave blank to browse full catalog...',
  'discover.sortPrefix': 'Sort: {label}',
  'discover.sort.popular': 'Most Popular',
  'discover.sort.rating': 'Top Rated (IMDb)',
  'discover.sort.newest': 'Newest First',
  'discover.sort.oldest': 'Oldest First',
  'discover.sort.title': 'Title (A–Z)',
  'discover.genresLabel': 'Genres (combine multiple for niche picks)',
  'discover.clearGenres': 'Clear genres ({count})',
  'discover.releaseYear': 'Release Year',
  'discover.yearFrom': 'From (e.g. 1990)',
  'discover.yearTo': 'To (e.g. 2025)',
  'discover.decadeClassic': 'Classic',
  'discover.minRating': 'Min IMDb Rating',
  'discover.ratingAny': 'Any',
  'discover.maxDuration': 'Max Duration',
  'discover.durationAny': 'Any length',
  'discover.duration90': '≤ 90m (Quick)',
  'discover.duration120': '≤ 120m (2h)',
  'discover.duration150': '≤ 150m (2h30)',
  'discover.originCountry': 'Origin Country',
  'discover.countryAny': 'Any country',
  'discover.hideTracked': 'Hide titles already in queue/diary',
  'discover.resetAll': 'Reset all',
  'discover.loadingCatalog': 'Loading catalog...',
  'discover.showingOne': 'Showing 1 title',
  'discover.showingMany': 'Showing {count} titles',
  'discover.matchingQuery': ' matching “{query}”',
  'discover.updating': 'Updating results...',
  'discover.emptyTitle': 'No titles matched this exact filter combination.',
  'discover.emptyDesc': 'Try removing one genre, widening the year range, or lowering the minimum IMDb rating — or load deeper pages.',
  'discover.scanDeeper': 'Scan Deeper Catalog',
  'discover.resetAllBtn': 'Reset All Filters',
  'discover.tapDetails': 'Tap Details for full info & trailer.',
  'discover.trailer': 'Trailer',
  'discover.inQueue': 'In Queue',
  'discover.watched': 'Watched',
  'discover.queueBtn': 'Queue',
  'discover.loadMore': 'Load More Titles',
  'discover.loadingMore': 'Loading more titles...',

  // Title Detail Modal
  'detail.alreadyInQueue': 'Already in Queue',
  'detail.alreadyWatched': 'Already in Watched Diary',
  'detail.addToQueue': 'Add to Watch Queue',
  'detail.playTrailer': 'Play Trailer',
  'detail.hideTrailer': 'Hide Trailer',
  'detail.openYoutube': 'Open on YouTube',
  'detail.findTrailer': 'Find Trailer',
  'detail.synopsis': 'Synopsis',
  'detail.loadingSynopsis': 'Loading synopsis...',
  'detail.noSynopsis': 'No synopsis available for this title.',
  'detail.director': 'Director',
  'detail.cast': 'Cast',

  // Quick Search Modal
  'search.title': 'Add to Watch Queue',
  'search.placeholder': 'Type a movie or series name (e.g. Harry Potter, Severance)...',
  'search.resultsOne': '1 result',
  'search.resultsMany': '{count} results',
  'search.addManually': 'Add manually',
  'search.hideManual': 'Hide manual entry',
  'search.customEntry': 'Custom Entry',
  'search.titlePlaceholder': 'Title',
  'search.yearOptional': 'Year (optional)',
  'search.notesOptional': 'Notes (optional)',
  'search.adding': 'Adding...',
  'search.addCustomItem': 'Add Custom Item',
  'search.idleTitle': 'Start typing to see instant suggestions',
  'search.idleDesc': 'Filter by All, Series, or Movies anytime — results update automatically.',
  'search.keepTyping': 'Keep typing or press Enter to search for “{query}”...',
  'search.noResults': 'No titles found for “{query}”.',
  'search.addManuallyCta': 'Add “{query}” manually',
  'search.added': 'Added',

  // Schedule Calendar
  'calendar.title': 'Watch Schedule & Time Budget',
  'calendar.hoursPerWeek': '{hours}h/week',
  'calendar.selectDayHint': 'Select at least one day of the week to build your schedule.',
  'calendar.hideRoutine': 'Hide Routine',
  'calendar.editRoutine': 'Edit Routine',
  'calendar.presets': 'Presets:',
  'calendar.presetWeekend35': 'Sat & Sun · 3.5h',
  'calendar.presetWeekend4': 'Sat & Sun · 4h',
  'calendar.presetFriSun': 'Fri–Sun',
  'calendar.presetDaily2': 'Every day · 2h',
  'calendar.off': 'Off',
  'calendar.maxMoviesDay': 'Max Movies / Day',
  'calendar.maxMoviesWeek': 'Max Movies / Week',
  'calendar.epsPerSession': 'Episodes / Session (Series)',
  'calendar.fitByHours': 'Fit by hours (no cap)',
  'calendar.moviesPerDay': '{n} movie(s) / day',
  'calendar.moviesPerWeek': '{n} movie(s) / week',
  'calendar.epsPerDay': '{n} episode(s) / day',
  'calendar.alternateLabel': 'Alternate series episodes & movies within each session',
  'calendar.syncedPartner': 'Synced with partner',
  'calendar.saveRoutine': 'Save Routine',
  'calendar.emptyQueueTitle': 'Nothing in your Watch Queue yet',
  'calendar.emptyQueueDesc': 'Add movies or series to automatically pack them into your available watch days.',
  'calendar.noDaysTitle': 'No watch days enabled',
  'calendar.noDaysDesc': 'Turn on at least one day of the week above (like Saturday & Sunday) to generate your calendar.',
  'calendar.upcomingSummary': 'Upcoming Calendar · {count} planned sessions ({duration})',
  'calendar.beyondWindow': '+{count} movie(s) beyond 6-week window',
  'calendar.freeSuffix': '({duration} free)',
  'calendar.openWindow': 'Open watch window — add more titles or wait for new episodes.',
  'calendar.newEp': 'New Ep',

  // Watched Diary
  'diary.emptyTitle': 'Watched Diary is Empty',
  'diary.emptyDesc': 'When you finish a movie or series from your queue, it moves here grouped by calendar date — newest days at the top.',
  'diary.title': 'Watched Diary ({count})',
  'diary.newestFirst': 'Newest first',
  'diary.recentlyWatched': 'Recently watched',
  'diary.reopen': 'Reopen',

  // Edit Item Modal
  'edit.title': 'Edit Title',
  'edit.fieldTitle': 'Title',
  'edit.fieldYear': 'Year',
  'edit.fieldStatus': 'Status',
  'edit.statusQueued': 'Queued',
  'edit.statusWatching': 'Watching',
  'edit.statusCompleted': 'Completed',
  'edit.coupleRating': 'Couple Rating (0–10)',
  'edit.currentSeason': 'Current Season',
  'edit.currentEpisode': 'Current Episode',
  'edit.watchedMinutes': 'Watched Minutes',
  'edit.totalMinutes': 'Total Minutes',
  'edit.optional': 'Optional',
  'edit.notes': 'Notes',
  'edit.notesPlaceholder': 'Friday movie night pick, favorite quotes...',
  'edit.saveChanges': 'Save Changes',

  // Partner Modal
  'partner.members': 'Members ({count})',
  'partner.inviteTitle': 'Invite Your Partner',
  'partner.inviteDesc': 'Generate a single-use code your partner can enter to sync with this watchlist.',
  'partner.generating': 'Generating...',
  'partner.generateCode': 'Generate Invite Code',
  'partner.switchSpace': 'Switch Couple Space',
  'partner.joinAnother': 'Join Another Space with Invite Code',
  'partner.pasteCode': 'Paste invite code',
  'partner.orCreate': 'Or Create a New Space',
  'partner.newSpacePlaceholder': 'New space name',

  // Settings Modal
  'settings.title': 'Settings',
  'settings.language': 'Language',
  'settings.langAuto': 'Auto-detect ({detected})',
  'settings.langPtBr': 'Português (Brasil)',
  'settings.langEn': 'English',
  'settings.region': 'Streaming Region (Watch Providers)',
  'settings.cacheTitle': 'Episodes & Streaming Cache',
  'settings.cacheDesc': 'Auto-refreshes once daily; tap to force refresh now.',
  'settings.refreshing': 'Refreshing...',
  'settings.refreshNow': 'Refresh Now',
  'settings.serverUrl': 'Backend Server URL',
  'settings.activeEndpoint': 'Active endpoint:',
  'settings.serverSaved': 'Server URL saved',
  'settings.serverReset': 'Reset to default API URL',

  // Install App Modal
  'install.title': 'Install & Share Watchbook',
  'install.pwaTitle': 'Install App Directly (Android, iPhone & PC)',
  'install.installed': 'Installed',
  'install.pwaDesc': 'Installs Watchbook to your home screen like a native app with auto-updates — no app store needed.',
  'install.pwaBtn': 'Install Watchbook App',
  'install.iosGuide': 'On iPhone / iPad Safari: tap the Share button at the bottom, then choose Add to Home Screen.',
  'install.browserGuide': 'In Chrome or Edge: open the browser menu (⋮) and tap Install app or Add to Home screen.',
  'install.apkTitle': 'Android Native App (.apk)',
  'install.apkDesc': 'Download the native Android APK pre-configured to sync with this server automatically. Enable “Install unknown apps” when prompted by Android.',
  'install.apkBtn': 'Download watchbook-android.apk',
  'install.shareTitle': 'Send Link to Your Partner',
  'install.shareDesc': 'Send this link so your partner can open & install Watchbook, then use your Couple Space invite code to sync both devices.',
  'install.shareBtn': 'Share / Copy',
  'install.shareText': 'Install Watchbook so we can track movies & series together!',
} as const;

export type TranslationKey = keyof typeof EN_MESSAGES;

const PT_BR_MESSAGES: Record<TranslationKey, string> = {
  // Common
  'common.loadingWatchbook': 'Carregando Watchbook...',
  'common.loadingWatchlist': 'Carregando lista compartilhada...',
  'common.loadError': 'Não foi possível carregar a lista do servidor.',
  'common.retry': 'Tentar novamente',
  'common.save': 'Salvar',
  'common.saving': 'Salvando...',
  'common.cancel': 'Cancelar',
  'common.edit': 'Editar',
  'common.delete': 'Remover',
  'common.details': 'Detalhes',
  'common.close': 'Fechar',
  'common.movie': 'Filme',
  'common.series': 'Série',
  'common.movies': 'Filmes',
  'common.all': 'Todos',
  'common.today': 'Hoje',
  'common.tomorrow': 'Amanhã',
  'common.yesterday': 'Ontem',
  'common.copied': 'Copiado',
  'common.copy': 'Copiar',
  'common.join': 'Entrar',
  'common.create': 'Criar',
  'common.reset': 'Redefinir',
  'common.signOut': 'Sair',

  // Sync & Nav
  'nav.queue': 'Fila ({count})',
  'nav.library': 'Biblioteca',
  'nav.calendar': 'Calendário',
  'nav.diary': 'Diário ({count})',
  'nav.addTitle': 'Adicionar',
  'nav.add': 'Novo',
  'sync.live': 'Ao vivo',
  'sync.syncing': 'Sincronizando',
  'sync.offline': 'Offline',
  'sync.refreshingDaily': 'Verificando episódios de hoje e onde assistir ({country})...',

  // Auth
  'auth.tagline': 'Seu diário compartilhado de filmes, séries, episódios e agenda do casal.',
  'auth.signIn': 'Entrar',
  'auth.createAccount': 'Criar Conta',
  'auth.displayName': 'Nome de exibição',
  'auth.displayNamePlaceholder': 'Leonardo',
  'auth.email': 'E-mail',
  'auth.emailPlaceholder': 'voce@exemplo.com',
  'auth.password': 'Senha',
  'auth.passwordMinHint': 'Mínimo de 6 caracteres',
  'auth.pleaseWait': 'Aguarde...',
  'auth.signInSubmit': 'Entrar no Watchbook',
  'auth.createSubmit': 'Criar Conta',
  'auth.unreachable': 'Não foi possível conectar ao servidor. Verifique sua internet ou a URL do servidor.',
  'auth.installAppCta': 'Instalar App / Baixar APK Android',
  'auth.serverConnection': 'Conexão do Servidor ({url})',
  'auth.customServerLabel': 'URL do Servidor (para celular / rede local)',
  'auth.serverUpdated': 'URL do servidor atualizada',

  // Onboarding
  'onboarding.welcome': 'Bem-vindo(a), {name}',
  'onboarding.title': 'Configure seu Watchbook Compartilhado',
  'onboarding.subtitle': 'Crie um espaço do casal ou entre usando o código de convite.',
  'onboarding.createSpaceTitle': 'Criar Espaço do Casal',
  'onboarding.createSpaceDesc': 'Comece uma fila compartilhada e gere um código de convite para seu par.',
  'onboarding.spaceName': 'Nome do Espaço',
  'onboarding.spaceNamePlaceholder': 'Cinema do Casal',
  'onboarding.streamingRegion': 'Região dos Streamings',
  'onboarding.creating': 'Criando...',
  'onboarding.createSpaceBtn': 'Criar Espaço',
  'onboarding.joinSpaceTitle': 'Entrar com Código de Convite',
  'onboarding.joinSpaceDesc': 'Já recebeu um código? Cole abaixo para sincronizar as listas.',
  'onboarding.inviteCode': 'Código de Convite',
  'onboarding.inviteCodePlaceholder': 'Digite o código de convite',
  'onboarding.joining': 'Entrando...',
  'onboarding.joinSpaceBtn': 'Entrar no Espaço',

  // Up Next & Queue
  'upnext.emptyTitle': 'Sua Fila está Vazia',
  'upnext.emptyDesc': 'Pesquise um filme ou série para escolher o que vocês vão assistir juntos.',
  'upnext.addBtn': 'Adicionar Filme ou Série',
  'upnext.badge': 'Próximo #1',
  'upnext.nextLatestEp': 'Próximo/Último Episódio: "{title}"',
  'upnext.notePrefix': 'Nota: {note}',
  'upnext.notStarted': 'Não iniciado',
  'upnext.watchedCode': 'Assistido {code}',
  'upnext.epsSuffix': ' / {count} eps',
  'upnext.nextSeason': 'Próx. Temp.',
  'upnext.resetTo': 'Ajustar p/ {target}',
  'upnext.notAiredYet': 'Ainda não lançou',
  'upnext.caughtUpWaiting': 'Em dia · Aguardando {code}',
  'upnext.caughtUp': 'Em dia',
  'upnext.minWatched': '{min} min assistidos',
  'upnext.findWhereToWatch': 'Ver Onde Assistir',
  'upnext.watchEpAndNext': 'Assistir Ep & Próximo',
  'upnext.rotateToNext': 'Ir p/ Próximo',
  'upnext.finishSeries': 'Concluir Série',
  'upnext.completeAndAdvance': 'Concluir e Avançar',
  'queue.title': 'Fila para Assistir ({count})',
  'queue.reorderHint': 'Arraste ou use as setas para reordenar',
  'queue.active': 'Atual',
  'queue.caughtUpShort': '(Em dia)',

  // Discover Library
  'discover.title': 'Biblioteca Completa & Descoberta',
  'discover.subtitle': 'Explore filmes e séries com filtros detalhados, sinopses e trailers — adicione direto na fila do casal.',
  'discover.filters': 'Filtros',
  'discover.searchPlaceholder': 'Busque títulos, franquias ou deixe vazio para explorar todo o catálogo...',
  'discover.sortPrefix': 'Ordenar: {label}',
  'discover.sort.popular': 'Mais Populares',
  'discover.sort.rating': 'Melhor Nota (IMDb)',
  'discover.sort.newest': 'Mais Recentes',
  'discover.sort.oldest': 'Mais Antigos',
  'discover.sort.title': 'Título (A–Z)',
  'discover.genresLabel': 'Gêneros (combine vários para buscas bem nichadas)',
  'discover.clearGenres': 'Limpar gêneros ({count})',
  'discover.releaseYear': 'Ano de Lançamento',
  'discover.yearFrom': 'De (ex: 1990)',
  'discover.yearTo': 'Até (ex: 2025)',
  'discover.decadeClassic': 'Clássicos',
  'discover.minRating': 'Nota Mínima IMDb',
  'discover.ratingAny': 'Qualquer',
  'discover.maxDuration': 'Duração Máxima',
  'discover.durationAny': 'Qualquer',
  'discover.duration90': '≤ 90m (Curto)',
  'discover.duration120': '≤ 120m (2h)',
  'discover.duration150': '≤ 150m (2h30)',
  'discover.originCountry': 'País de Origem',
  'discover.countryAny': 'Qualquer país',
  'discover.hideTracked': 'Ocultar títulos já na fila/diário',
  'discover.resetAll': 'Limpar tudo',
  'discover.loadingCatalog': 'Carregando catálogo...',
  'discover.showingOne': 'Mostrando 1 título',
  'discover.showingMany': 'Mostrando {count} títulos',
  'discover.matchingQuery': ' para “{query}”',
  'discover.updating': 'Atualizando resultados...',
  'discover.emptyTitle': 'Nenhum título encontrado com essa combinação de filtros.',
  'discover.emptyDesc': 'Tente remover um gênero, ampliar o intervalo de anos ou diminuir a nota mínima — ou buscar em páginas mais profundas.',
  'discover.scanDeeper': 'Buscar Mais Fundo',
  'discover.resetAllBtn': 'Limpar Todos os Filtros',
  'discover.tapDetails': 'Toque em Detalhes para ver sinopse e trailer.',
  'discover.trailer': 'Trailer',
  'discover.inQueue': 'Na Fila',
  'discover.watched': 'Assistido',
  'discover.queueBtn': 'Fila',
  'discover.loadMore': 'Carregar Mais Títulos',
  'discover.loadingMore': 'Carregando mais títulos...',

  // Title Detail Modal
  'detail.alreadyInQueue': 'Já está na Fila',
  'detail.alreadyWatched': 'Já está no Diário',
  'detail.addToQueue': 'Adicionar à Fila',
  'detail.playTrailer': 'Ver Trailer Aqui',
  'detail.hideTrailer': 'Fechar Trailer',
  'detail.openYoutube': 'Abrir no YouTube',
  'detail.findTrailer': 'Buscar Trailer',
  'detail.synopsis': 'Sinopse',
  'detail.loadingSynopsis': 'Carregando sinopse...',
  'detail.noSynopsis': 'Sem sinopse disponível para este título.',
  'detail.director': 'Direção',
  'detail.cast': 'Elenco',

  // Quick Search Modal
  'search.title': 'Adicionar à Fila',
  'search.placeholder': 'Digite o nome de um filme ou série (ex: Harry Potter, Breaking Bad)...',
  'search.resultsOne': '1 resultado',
  'search.resultsMany': '{count} resultados',
  'search.addManually': 'Adicionar manualmente',
  'search.hideManual': 'Ocultar manual',
  'search.customEntry': 'Cadastro Manual',
  'search.titlePlaceholder': 'Título',
  'search.yearOptional': 'Ano (opcional)',
  'search.notesOptional': 'Anotações (opcional)',
  'search.adding': 'Adicionando...',
  'search.addCustomItem': 'Adicionar Manualmente',
  'search.idleTitle': 'Comece a digitar para ver sugestões na hora',
  'search.idleDesc': 'Alterne entre Todos, Séries ou Filmes quando quiser — os resultados atualizam sozinhos.',
  'search.keepTyping': 'Continue digitando ou pressione Enter para buscar “{query}”...',
  'search.noResults': 'Nenhum título encontrado para “{query}”.',
  'search.addManuallyCta': 'Adicionar “{query}” manualmente',
  'search.added': 'Adicionado',

  // Schedule Calendar
  'calendar.title': 'Calendário & Tempo Disponível',
  'calendar.hoursPerWeek': '{hours}h/semana',
  'calendar.selectDayHint': 'Selecione pelo menos um dia da semana para montar seu cronograma.',
  'calendar.hideRoutine': 'Ocultar Rotina',
  'calendar.editRoutine': 'Editar Rotina',
  'calendar.presets': 'Atalhos:',
  'calendar.presetWeekend35': 'Sáb e Dom · 3.5h',
  'calendar.presetWeekend4': 'Sáb e Dom · 4h',
  'calendar.presetFriSun': 'Sex–Dom',
  'calendar.presetDaily2': 'Todo dia · 2h',
  'calendar.off': 'Livre',
  'calendar.maxMoviesDay': 'Máx. Filmes / Dia',
  'calendar.maxMoviesWeek': 'Máx. Filmes / Semana',
  'calendar.epsPerSession': 'Episódios / Sessão (Séries)',
  'calendar.fitByHours': 'Encaixar pelas horas (sem limite)',
  'calendar.moviesPerDay': '{n} filme(s) / dia',
  'calendar.moviesPerWeek': '{n} filme(s) / semana',
  'calendar.epsPerDay': '{n} episódio(s) / dia',
  'calendar.alternateLabel': 'Alternar episódios de séries e filmes em cada sessão',
  'calendar.syncedPartner': 'Sincronizado com o casal',
  'calendar.saveRoutine': 'Salvar Rotina',
  'calendar.emptyQueueTitle': 'Nada na Fila ainda',
  'calendar.emptyQueueDesc': 'Adicione filmes ou séries para encaixá-los automaticamente nos seus dias livres.',
  'calendar.noDaysTitle': 'Nenhum dia habilitado',
  'calendar.noDaysDesc': 'Ative pelo menos um dia da semana acima (como Sábado e Domingo) para gerar o calendário.',
  'calendar.upcomingSummary': 'Próximas Sessões · {count} itens planejados ({duration})',
  'calendar.beyondWindow': '+{count} filme(s) além da janela de 6 semanas',
  'calendar.freeSuffix': '({duration} livres)',
  'calendar.openWindow': 'Tempo livre — adicione mais títulos ou aguarde novos episódios.',
  'calendar.newEp': 'Novo Ep',

  // Watched Diary
  'diary.emptyTitle': 'Diário de Assistidos Vazio',
  'diary.emptyDesc': 'Quando você concluir um filme ou série da fila, ele aparece aqui organizado por data — dias mais recentes no topo.',
  'diary.title': 'Diário de Assistidos ({count})',
  'diary.newestFirst': 'Mais recentes primeiro',
  'diary.recentlyWatched': 'Assistido recentemente',
  'diary.reopen': 'Reabrir',

  // Edit Item Modal
  'edit.title': 'Editar Título',
  'edit.fieldTitle': 'Título',
  'edit.fieldYear': 'Ano',
  'edit.fieldStatus': 'Status',
  'edit.statusQueued': 'Na Fila',
  'edit.statusWatching': 'Assistindo',
  'edit.statusCompleted': 'Concluído',
  'edit.coupleRating': 'Nota do Casal (0–10)',
  'edit.currentSeason': 'Temporada Atual',
  'edit.currentEpisode': 'Episódio Atual',
  'edit.watchedMinutes': 'Minutos Assistidos',
  'edit.totalMinutes': 'Duração Total (min)',
  'edit.optional': 'Opcional',
  'edit.notes': 'Anotações',
  'edit.notesPlaceholder': 'Escolha de sexta-feira, frases favoritas...',
  'edit.saveChanges': 'Salvar Alterações',

  // Partner Modal
  'partner.members': 'Membros ({count})',
  'partner.inviteTitle': 'Convidar seu Par',
  'partner.inviteDesc': 'Gere um código de uso único para sincronizar a mesma fila e calendário.',
  'partner.generating': 'Gerando...',
  'partner.generateCode': 'Gerar Código de Convite',
  'partner.switchSpace': 'Trocar Espaço do Casal',
  'partner.joinAnother': 'Entrar em Outro Espaço com Código',
  'partner.pasteCode': 'Cole o código de convite',
  'partner.orCreate': 'Ou Criar um Novo Espaço',
  'partner.newSpacePlaceholder': 'Nome do novo espaço',

  // Settings Modal
  'settings.title': 'Configurações',
  'settings.language': 'Idioma',
  'settings.langAuto': 'Automático ({detected})',
  'settings.langPtBr': 'Português (Brasil)',
  'settings.langEn': 'English',
  'settings.region': 'Região dos Streamings (Onde Assistir)',
  'settings.cacheTitle': 'Cache de Episódios e Streamings',
  'settings.cacheDesc': 'Atualiza automaticamente 1x por dia; toque para atualizar agora.',
  'settings.refreshing': 'Atualizando...',
  'settings.refreshNow': 'Atualizar Agora',
  'settings.serverUrl': 'URL do Servidor Backend',
  'settings.activeEndpoint': 'Endpoint ativo:',
  'settings.serverSaved': 'URL do servidor salva',
  'settings.serverReset': 'Restaurado para a URL padrão',

  // Install App Modal
  'install.title': 'Instalar e Compartilhar Watchbook',
  'install.pwaTitle': 'Instalar App Direto (Android, iPhone e PC)',
  'install.installed': 'Instalado',
  'install.pwaDesc': 'Instala o Watchbook na tela inicial como aplicativo nativo com atualizações automáticas — sem precisar de loja.',
  'install.pwaBtn': 'Instalar App Watchbook',
  'install.iosGuide': 'No Safari (iPhone / iPad): toque no botão Compartilhar na barra inferior e escolha Adicionar à Tela de Início.',
  'install.browserGuide': 'No Chrome ou Edge: abra o menu do navegador (⋮) e toque em Instalar aplicativo ou Adicionar à tela inicial.',
  'install.apkTitle': 'Aplicativo Nativo Android (.apk)',
  'install.apkDesc': 'Baixe o APK nativo para Android já conectado automaticamente a este servidor. Autorize “Instalar apps desconhecidos” quando o Android pedir.',
  'install.apkBtn': 'Baixar watchbook-android.apk',
  'install.shareTitle': 'Enviar Link para seu Par',
  'install.shareDesc': 'Envie este link para ela abrir e instalar o Watchbook, e depois passe o código de convite do Espaço do Casal para sincronizar tudo.',
  'install.shareBtn': 'Compartilhar / Copiar',
  'install.shareText': 'Instala o Watchbook pra gente acompanhar nossos filmes e séries juntos!',
};

const TRANSLATIONS: Record<ResolvedLanguage, Record<TranslationKey, string>> = {
  en: EN_MESSAGES,
  'pt-BR': PT_BR_MESSAGES,
};

export function translate(
  lang: ResolvedLanguage,
  key: TranslationKey,
  vars?: Record<string, string | number>,
): string {
  let text = TRANSLATIONS[lang][key] ?? EN_MESSAGES[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}

const GENRE_PT_BR: Record<string, string> = {
  Action: 'Ação',
  Adventure: 'Aventura',
  Animation: 'Animação',
  Biography: 'Biografia',
  Comedy: 'Comédia',
  Crime: 'Crime',
  Documentary: 'Documentário',
  Drama: 'Drama',
  Family: 'Família',
  Fantasy: 'Fantasia',
  History: 'História',
  Horror: 'Terror',
  Mystery: 'Mistério',
  Romance: 'Romance',
  'Sci-Fi': 'Ficção Científica',
  Sport: 'Esporte',
  Thriller: 'Suspense',
  War: 'Guerra',
  Western: 'Faroeste',
  'Reality-TV': 'Reality Show',
  'Talk-Show': 'Talk Show',
  'Game-Show': 'Game Show',
};

export function translateGenre(lang: ResolvedLanguage, genre: string): string {
  if (lang === 'pt-BR') {
    return GENRE_PT_BR[genre] ?? genre;
  }
  return genre;
}

const COUNTRY_PT_BR: Record<string, string> = {
  'United States': 'Estados Unidos',
  'United Kingdom': 'Reino Unido',
  Japan: 'Japão',
  'South Korea': 'Coreia do Sul',
  France: 'França',
  Brazil: 'Brasil',
  Spain: 'Espanha',
  Germany: 'Alemanha',
  Italy: 'Itália',
  Canada: 'Canadá',
  Mexico: 'México',
  India: 'Índia',
  Sweden: 'Suécia',
};

export function translateCountryName(
  lang: ResolvedLanguage,
  country: string,
): string {
  if (lang === 'pt-BR') {
    return COUNTRY_PT_BR[country] ?? country;
  }
  return country;
}

const WEEKDAY_LABELS: Record<
  ResolvedLanguage,
  Record<'0' | '1' | '2' | '3' | '4' | '5' | '6', { short: string; label: string }>
> = {
  en: {
    '1': { short: 'Mon', label: 'Monday' },
    '2': { short: 'Tue', label: 'Tuesday' },
    '3': { short: 'Wed', label: 'Wednesday' },
    '4': { short: 'Thu', label: 'Thursday' },
    '5': { short: 'Fri', label: 'Friday' },
    '6': { short: 'Sat', label: 'Saturday' },
    '0': { short: 'Sun', label: 'Sunday' },
  },
  'pt-BR': {
    '1': { short: 'Seg', label: 'Segunda' },
    '2': { short: 'Ter', label: 'Terça' },
    '3': { short: 'Qua', label: 'Quarta' },
    '4': { short: 'Qui', label: 'Quinta' },
    '5': { short: 'Sex', label: 'Sexta' },
    '6': { short: 'Sáb', label: 'Sábado' },
    '0': { short: 'Dom', label: 'Domingo' },
  },
};

export function getWeekdayLabels(lang: ResolvedLanguage) {
  return WEEKDAY_LABELS[lang];
}

export function formatCalendarDate(
  date: Date,
  lang: ResolvedLanguage,
  includeYear: boolean,
): string {
  try {
    const formatted = new Intl.DateTimeFormat(lang, {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      ...(includeYear ? { year: 'numeric' } : {}),
    }).format(date);
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}
