export const it = {
  appName: 'LeStreaming',
  nav: {
    home: 'Home',
    search: 'Cerca',
    library: 'Libreria',
    settings: 'Impostazioni'
  },
  common: {
    play: 'Riproduci',
    resume: 'Riprendi',
    chooseSource: 'Scegli fonte',
    watchLater: 'Guarda dopo',
    markWatched: 'Segna come visto',
    markUnwatched: 'Segna come non visto',
    save: 'Salva',
    cancel: 'Annulla',
    close: 'Chiudi',
    back: 'Indietro',
    retry: 'Riprova',
    loading: 'Caricamento…',
    confirm: 'Conferma',
    delete: 'Elimina',
    add: 'Aggiungi',
    verify: 'Verifica'
  },
  errors: {
    genericTitle: 'Qualcosa è andato storto',
    genericBody: 'Si è verificato un errore imprevisto. Ricarica la schermata per continuare.',
    reload: 'Ricarica'
  },
  placeholders: {
    home: 'I tuoi film e le tue serie appariranno qui.',
    search: 'Cerca film e serie TV dai tuoi addon.',
    library: 'Guarda dopo, già visti e statistiche.',
    settings: 'Configura addon, account debrid, lingue e player.'
  }
} as const

export type I18nStrings = typeof it
