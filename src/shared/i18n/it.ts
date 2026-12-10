export const it = {
  appName: 'LeStreaming',
  nav: {
    home: 'Home',
    search: 'Cerca',
    library: 'Libreria',
    settings: 'Impostazioni',
    searchPlaceholder: 'Cerca un film o una serie…',
    help: 'Aiuto: mostrami come si usa questa pagina',
    helpShort: 'Aiuto'
  },
  common: {
    play: 'Riproduci',
    resume: 'Riprendi',
    chooseSource: 'Scegli fonte',
    watchLater: 'Guarda dopo',
    inWatchLater: 'In "Guarda dopo"',
    markWatched: 'Segna come visto',
    markUnwatched: 'Segna come non visto',
    watched: 'Visto',
    save: 'Salva',
    saved: 'Salvato',
    cancel: 'Annulla',
    close: 'Chiudi',
    back: 'Indietro',
    next: 'Avanti',
    retry: 'Riprova',
    loading: 'Caricamento…',
    confirm: 'Conferma',
    delete: 'Elimina',
    remove: 'Rimuovi',
    add: 'Aggiungi',
    verify: 'Verifica',
    details: 'Dettagli',
    watch: 'Guarda',
    yes: 'Sì',
    no: 'No',
    skip: 'Salta',
    on: 'Attivo',
    off: 'Non attivo',
    open: 'Apri',
    seeMore: 'Mostra di più',
    unknownError: 'Qualcosa non ha funzionato. Riprova tra poco.'
  },
  errors: {
    genericTitle: 'Qualcosa è andato storto',
    genericBody: 'Si è verificato un errore imprevisto. Ricarica la schermata per continuare.',
    reload: 'Ricarica'
  },
  row: {
    error: 'Impossibile caricare',
    scrollLeft: 'Scorri a sinistra',
    scrollRight: 'Scorri a destra'
  },
  home: {
    continueWatching: 'Continua a guardare',
    watchLater: 'Guarda dopo',
    emptyTitle: 'Non c’è ancora niente da mostrare',
    emptyBody:
      'Non riesco a trovare i cataloghi. Controlla la connessione a internet e che gli addon siano attivi in Impostazioni.',
    unavailableTitle: 'Cataloghi non disponibili al momento',
    unavailableBody:
      'Nessun catalogo ha risposto. Controlla la connessione a internet e riprova, oppure verifica gli addon attivi in Impostazioni.',
    openAddons: 'Controlla gli addon',
    heroPlay: 'Guarda',
    heroDetails: 'Dettagli',
    nextEpisode: 'Prossimo:'
  },
  search: {
    title: 'Cerca',
    placeholder: 'Scrivi il nome di un film o di una serie…',
    help: 'Scrivi almeno due lettere. I risultati compaiono da soli.',
    movies: 'Film',
    series: 'Serie',
    none: 'Nessun risultato',
    noneBody: 'Prova a scrivere il nome in modo diverso, magari più corto.',
    searching: 'Sto cercando…',
    error: 'La ricerca non è riuscita. Riprova.'
  },
  detail: {
    notFoundTitle: 'Non riesco a trovare questo titolo',
    play: 'Riproduci',
    resumeFrom: (t: string) => `Riprendi da ${t}`,
    playEpisode: (code: string) => `Riproduci ${code}`,
    resumeEpisode: (code: string, t: string) => `Riprendi ${code} da ${t}`,
    rewatch: (code: string) => `Rivedi ${code}`,
    cast: 'Cast',
    seasonSummary: (watched: number, total: number, remaining: number) =>
      `Hai visto ${watched} ${watched === 1 ? 'episodio' : 'episodi'} su ${total} · ${
        remaining === 0 ? 'li hai visti tutti!' : remaining === 1 ? 'ne manca 1' : `ne mancano ${remaining}`
      }`,
    markSeasonWatched: 'Segna stagione come vista',
    episode: (n: number) => `Episodio ${n}`,
    notReleased: (d: string) => (d ? `Esce il ${d}` : 'Non ancora uscito'),
    noEpisodes: 'Non ci sono episodi disponibili per questo titolo.',
    noReleasedEpisodes: 'Gli episodi di questa serie non sono ancora usciti.',
    episodeNotFound: 'Non ho trovato quell’episodio. Scegline uno dall’elenco qui sotto.',
    seasons: 'Stagioni',
    season: 'Stagione',
    watchedBadge: 'Visto',
    toggleWatched: 'Segna come visto / non visto',
    minutes: 'min'
  },
  play: {
    searching: 'Sto cercando le fonti…',
    searchingBody: 'Può volerci qualche secondo. Non chiudere questa finestra.',
    found: (n: number) => (n === 1 ? 'Trovata 1 fonte finora' : `Trovate ${n} fonti finora`),
    starting: 'Avvio della fonte migliore…',
    startingIn: (s: number) => `Parte tra ${s} secondi`,
    chooseMyself: 'Scegli io',
    startNow: 'Avvia subito',
    chooseTitle: 'Scegli la fonte',
    chooseHelp:
      'La prima in lista è la migliore: di solito conviene sceglierla. "Pronto subito" significa che parte senza attese.',
    searchingMore: 'Sto cercando altre fonti…',
    showPartialNow: 'Vedi subito le fonti trovate',
    noneTitle: 'Nessuna fonte trovata',
    noneBody: 'Per avviare i video serve la chiave AllDebrid. Configurala nelle Impostazioni.',
    noneBodyConfigured: 'Al momento non ci sono fonti disponibili per questo titolo.',
    noneHelp: 'Puoi riprovare tra qualche minuto: a volte i server sono occupati.',
    goSettings: 'Configura AllDebrid',
    openError: 'Non sono riuscito ad avviare il video. Prova un’altra fonte.',
    errorTitle: 'Ricerca non riuscita',
    recommended: 'Consigliata',
    unknownName: 'Fonte senza nome'
  },
  library: {
    title: 'Libreria',
    tabLater: 'Guarda dopo',
    tabWatched: 'Già visti',
    tabStats: 'Statistiche',
    laterHelp:
      'I titoli che vuoi guardare. Trascinali, oppure usa le frecce ↑ ↓, per decidere cosa vedere per primo.',
    laterEmptyTitle: 'La lista è vuota',
    laterEmptyBody: 'Quando trovi un film o una serie interessante, premi "Guarda dopo" e lo troverai qui.',
    moveUp: 'Sposta su',
    moveDown: 'Sposta giù',
    drag: 'Trascina per spostare',
    watchedEmptyTitle: 'Non hai ancora visto niente',
    watchedEmptyBody: 'I film e le serie che guardi appariranno qui.',
    episodesSeen: (n: number) => (n === 1 ? '1 episodio visto' : `${n} episodi visti`),
    movieSeen: 'Film visto',
    statTotal: 'Tempo totale guardato',
    stat30: 'Ultimi 30 giorni',
    statMovies: 'Film visti',
    statEpisodes: 'Episodi visti',
    topSeries: 'Le serie che guardi di più',
    noStats: 'Le statistiche compariranno quando avrai guardato qualcosa.'
  },
  settings: {
    title: 'Impostazioni',
    general: 'Generale',
    playback: 'Riproduzione',
    languages: 'Lingue e sottotitoli',
    debrid: 'Account AllDebrid',
    addons: 'Addon',
    about: 'Informazioni',
    saved: 'Impostazione salvata',
    saveError: 'Non sono riuscito a salvare.',
    tutorials: 'Suggerimenti guidati',
    tutorialsHelp:
      'Piccoli fumetti che ti spiegano come usare ogni pagina, la prima volta che la apri.',
    tutorialsReset: 'Rivedi i suggerimenti',
    tutorialsResetDone: 'Ok! I suggerimenti ricompariranno nelle pagine.',
    textSize: 'Dimensione del testo',
    textSizeHelp: 'Ingrandisce tutte le scritte dell’app, se fai fatica a leggere.',
    textNormal: 'Normale',
    textLarge: 'Grande',
    textXLarge: 'Molto grande',
    hdr: 'Colori HDR',
    hdrHelp:
      'Con uno schermo HDR i colori sono più vivi. Se vedi i colori spenti o i film troppo scuri, disattivalo.',
    maxQuality: 'Qualità massima',
    maxQualityHelp:
      'Sceglie la qualità più alta che l’app proverà a usare. Se internet è lento, scegli una qualità più bassa.',
    volume: 'Volume di partenza',
    volumeHelp: 'Il volume con cui parte ogni film.',
    autoplayNext: 'Episodio successivo automatico',
    autoplayNextHelp: 'Quando finisce un episodio, parte da solo il prossimo.',
    audioLangs: 'Lingue audio preferite',
    audioLangsHelp:
      'Scegli le lingue in cui preferisci ascoltare. La prima in elenco ha la precedenza.',
    subLangs: 'Lingue dei sottotitoli',
    subLangsHelp: 'Le lingue dei sottotitoli che preferisci. La prima ha la precedenza.',
    moveUp: 'Più importante',
    moveDown: 'Meno importante',
    subsMode: 'Quando mostrare i sottotitoli',
    subsModeAuto: 'Automatico',
    subsModeAlways: 'Sempre',
    subsModeOff: 'Mai',
    subsModeHelp:
      'Automatico: i sottotitoli compaiono solo se il video non ha l’audio nella tua lingua. Sempre: li vedi sempre. Mai: non li vedi mai.',
    subStyle: 'Aspetto dei sottotitoli',
    subStyleHelp: 'Cambia dimensione e colori: l’anteprima qui sotto si aggiorna subito.',
    subScale: 'Dimensione',
    subPos: 'Altezza dal fondo',
    subColor: 'Colore del testo',
    subBack: 'Sfondo dietro al testo',
    subBackOpacity: 'Quanto è scuro lo sfondo',
    subPreview: 'Così si leggeranno i sottotitoli.',
    subDelay: 'Ritardo predefinito',
    subDelayHelp:
      'Se i sottotitoli arrivano sempre in ritardo o in anticipo, puoi correggerli qui. Di solito va lasciato a 0.',
    seconds: 'secondi'
  },
  debrid: {
    title: 'Account AllDebrid',
    intro:
      'AllDebrid è il servizio a pagamento che permette ai film di partire veloci e senza interruzioni. Serve la “chiave” del tuo account.',
    keyLabel: 'Chiave AllDebrid',
    keyPlaceholder: 'Incolla qui la chiave',
    save: 'Salva e verifica',
    saving: 'Sto controllando…',
    stored: 'Una chiave è già salvata',
    activeUntil: (d: string) => `Account attivo fino al ${d}`,
    activeNoDate: 'Account attivo',
    notPremium: 'La chiave è valida, ma l’abbonamento non risulta attivo.',
    invalid: 'La chiave non funziona. Controlla di averla copiata per intero.',
    howTitle: 'Dove trovo la chiave?',
    how1: 'Premi il pulsante qui sotto: si apre il sito alldebrid.com.',
    how2: 'Accedi con il tuo account.',
    how3: 'Nella pagina che si apre, crea o copia una “chiave API” (è una lunga serie di lettere e numeri).',
    how4: 'Torna qui, incolla la chiave nel riquadro e premi “Salva e verifica”.',
    openSite: 'Apri alldebrid.com',
    helpKey: 'La chiave è come una password: serve all’app per usare il tuo abbonamento. Non condividerla con nessuno.'
  },
  addons: {
    title: 'Addon',
    intro:
      'Gli addon sono le “fonti” di film e serie: uno fornisce i cataloghi, un altro i video, un altro i sottotitoli. L’ordine conta: quelli in alto hanno la precedenza.',
    enabled: 'Attivo',
    configure: 'Configura',
    uninstall: 'Disinstalla',
    uninstallTitle: 'Disinstallare questo addon?',
    uninstallBody: (n: string) => `Vuoi davvero disinstallare “${n}”? Potrai sempre reinstallarlo.`,
    moveUp: 'Sposta su',
    moveDown: 'Sposta giù',
    installTitle: 'Installa addon da link',
    installHelp:
      'Hai ricevuto il link di un addon (inizia con https:// oppure stremio://)? Incollalo qui. Installa solo addon di cui ti fidi.',
    installPlaceholder: 'https://… oppure stremio://…',
    installButton: 'Installa',
    installed: 'Addon installato',
    installError: 'Non sono riuscito a installare l’addon. Controlla il link.',
    empty: 'Nessun addon installato.',
    servicesTitle: 'Chiavi e collegamenti',
    servicesHelp: 'Servizi esterni che migliorano titoli, trame e consigli.',
    native: 'Integrato',
    back: 'Torna agli addon',
    importKeysTitle: 'Importa le chiavi da un file AIOMetadata',
    importKeysHelp:
      'Se hai un file esportato da AIOMetadata, puoi caricare da lì le chiavi TMDB e Trakt senza ricopiarle a mano.',
    importKeysButton: 'Scegli il file…',
    importKeysDone: (n: number) => (n === 0 ? 'Nessuna chiave trovata nel file.' : `Importate ${n} chiavi.`)
  },
  torrentio: {
    title: 'Torrentio',
    intro:
      'Torrentio cerca i video per te. Di solito non serve toccare nulla: queste opzioni servono solo se vuoi affinare i risultati.',
    providers: 'Siti da cui cercare',
    providersHelp: 'Più siti selezionati = più risultati, ma la ricerca può essere un po’ più lenta.',
    sort: 'Come ordinare i risultati',
    sortHelp: 'In genere conviene “Qualità, poi dimensione”.',
    languages: 'Lingue preferite',
    languagesHelp: 'I video in queste lingue vengono mostrati per primi. Gli altri restano disponibili.',
    exclude: 'Escludi queste qualità',
    excludeHelp: 'Le qualità segnate non verranno mai mostrate. Di solito si escludono “Cam” e “Screener” (registrazioni dal cinema).',
    limit: 'Massimo risultati per qualità',
    limitHelp: 'Lascia vuoto per non mettere limiti. Un numero basso rende la lista più corta e chiara.',
    sizeMovie: 'Dimensione massima film (GB)',
    sizeSeries: 'Dimensione massima episodio (GB)',
    sizeHelp: 'Lascia vuoto per non avere limiti. Utile se internet è lento.',
    debridOpts: 'Opzioni AllDebrid',
    save: 'Salva impostazioni',
    saved: 'Torrentio aggiornato',
    official: 'Apri configuratore ufficiale',
    officialHelp:
      'Per esperti: si apre il sito ufficiale di Torrentio; quando finisci, l’app prende da sola la configurazione.',
    officialDone: 'Configurazione importata da Torrentio'
  },
  aio: {
    title: 'AIOStreams',
    intro: 'AIOStreams riunisce molte fonti in una sola. Qui carichi la tua configurazione dal file esportato.',
    status: 'Stato',
    configured: 'Configurato',
    notConfigured: 'Non configurato',
    instance: 'Server',
    lastSync: 'Ultimo aggiornamento',
    never: 'Mai',
    import: 'Importa configurazione',
    importFile: 'Scegli un altro file…',
    importHelp:
      'Scegli il file “aiostreams-config-….json” che hai esportato (di solito è nella cartella Download).',
    found: 'Ho trovato questo file:',
    useFound: 'Importa questo file',
    importing: 'Sto importando…',
    done: 'Configurazione importata',
    error: 'Importazione non riuscita. Controlla il file e riprova.'
  },
  tmdb: {
    title: 'TMDB',
    intro:
      'TMDB fornisce titoli, trame, foto e informazioni degli episodi in italiano. È gratuito, ma serve una chiave personale.',
    keyLabel: 'Chiave TMDB (API key)',
    keyPlaceholder: 'Incolla qui la chiave',
    stored: 'Una chiave è già salvata',
    howTitle: 'Come ottengo la chiave?',
    how1: 'Premi il pulsante qui sotto: si apre il sito di TMDB.',
    how2: 'Crea un account gratuito (o accedi).',
    how3: 'Vai in Impostazioni → API e richiedi una chiave (scegli “Developer”, uso personale).',
    how4: 'Copia la “API Key” e incollala qui.',
    openSite: 'Apri themoviedb.org',
    saved: 'Chiave TMDB salvata',
    optional: 'Facoltativa: senza chiave l’app funziona lo stesso, ma con meno informazioni in italiano.'
  },
  trakt: {
    title: 'Trakt',
    intro:
      'Trakt tiene traccia di ciò che guardi e ti dà consigli. Facoltativo: serve un “Client ID” gratuito.',
    clientId: 'Client ID di Trakt',
    clientIdHelp: 'Lo trovi creando un’app gratuita su trakt.tv/oauth/applications.',
    saveId: 'Salva',
    connect: 'Collega account',
    disconnect: 'Scollega',
    connected: 'Account Trakt collegato',
    connectedAs: (u: string) => `Collegato come ${u}`,
    stepTitle: 'Collega il tuo account',
    step1: '1. Apri questo indirizzo:',
    step2: '2. Scrivi questo codice:',
    waiting: 'Sto aspettando che tu confermi sul sito…',
    expired: 'Il codice è scaduto. Premi di nuovo “Collega account”.',
    denied: 'Collegamento rifiutato.',
    needId: 'Prima salva il Client ID.',
    openUrl: 'Apri la pagina'
  },
  opensubs: {
    title: 'OpenSubtitles',
    body:
      'OpenSubtitles fornisce i sottotitoli quando il video non li ha già dentro. È già attivo e non richiede nessuna configurazione.'
  },
  about: {
    title: 'Informazioni',
    version: 'Versione',
    body: 'LeStreaming: film e serie, semplici da guardare.'
  },
  onboarding: {
    welcomeTitle: 'Benvenuto in LeStreaming',
    welcomeBody: 'Ti aiuto a preparare tutto in pochi passaggi. Ci vuole circa un minuto.',
    start: 'Cominciamo',
    tipsTitle: 'Vuoi i suggerimenti guidati mentre usi l’app?',
    tipsBody:
      'Sono piccoli fumetti che ti spiegano a cosa servono i pulsanti, la prima volta che apri ogni pagina. Potrai cambiare idea in Impostazioni.',
    tipsYes: 'Sì, mostrameli',
    tipsNo: 'No, grazie',
    debridTitle: 'La tua chiave AllDebrid',
    debridBody: 'Serve per far partire i video. Se non ce l’hai a portata di mano, puoi farlo più tardi.',
    aioTitle: 'Importa la configurazione AIOStreams',
    aioBody: 'Facoltativo. Se hai già esportato un file di configurazione, caricalo ora.',
    tmdbTitle: 'Chiave TMDB',
    tmdbBody: 'Facoltativa: serve per avere titoli e trame in italiano.',
    doneTitle: 'Tutto pronto!',
    doneBody: 'Buona visione. Se ti serve aiuto, premi il pulsante “?” in alto in qualsiasi momento.',
    finish: 'Entra in LeStreaming',
    skipStep: 'Salta questo passaggio',
    step: (n: number, t: number) => `Passo ${n} di ${t}`
  },
  tour: {
    next: 'Avanti',
    gotIt: 'Ho capito',
    never: 'Non mostrare più',
    home: [
      { target: 'home-hero', text: 'Qui c’è il titolo in evidenza. Premi “Guarda” per cominciare subito.' },
      { target: 'home-rows', text: 'Sotto trovi tanti film e serie. Usa le frecce ai lati, oppure trascina con il mouse, per scorrere.' },
      { target: 'nav-search', text: 'Con “Cerca” trovi un film o una serie scrivendo il nome.' }
    ],
    detail: [
      { target: 'detail-play', text: 'Questo è il pulsante principale: fa partire il film (o il prossimo episodio da vedere).' },
      { target: 'detail-later', text: '“Guarda dopo” salva il titolo nella tua lista per più tardi.' },
      { target: 'detail-episodes', text: 'Per le serie, qui scegli stagione ed episodio. La spunta segna gli episodi già visti.' }
    ],
    library: [
      { target: 'library-tabs', text: 'Qui trovi i titoli da guardare dopo, quelli già visti e le statistiche.' },
      { target: 'library-content', text: 'In “Guarda dopo” puoi cambiare l’ordine con le frecce ↑ ↓ o trascinando.' }
    ],
    settings: [
      { target: 'settings-menu', text: 'Qui scegli cosa modificare: testo, riproduzione, lingue, account e addon.' },
      { target: 'settings-content', text: 'Ogni opzione ha un “?” che spiega a cosa serve, in parole semplici.' }
    ]
  },
  help: {
    label: 'Cos’è questo?'
  }
} as const

export type I18nStrings = typeof it
