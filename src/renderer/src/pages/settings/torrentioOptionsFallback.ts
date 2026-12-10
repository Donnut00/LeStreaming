// MERGE: switch to shared/torrentioOptions (created by WP2) once merged.
// Values from research-addons §2 (Torrentio options), with Italian labels.

export interface Option {
  value: string
  label: string
}

export const TORRENTIO_PROVIDERS: Option[] = [
  { value: 'yts', label: 'YTS' },
  { value: 'eztv', label: 'EZTV' },
  { value: 'rarbg', label: 'RARBG' },
  { value: '1337x', label: '1337x' },
  { value: 'ext', label: 'EXT' },
  { value: 'thepiratebay', label: 'The Pirate Bay' },
  { value: 'kickasstorrents', label: 'KickassTorrents' },
  { value: 'torrentgalaxy', label: 'TorrentGalaxy' },
  { value: 'uindex', label: 'UIndex' },
  { value: 'knaben', label: 'Knaben' },
  { value: 'magnetdl', label: 'MagnetDL' },
  { value: 'horriblesubs', label: 'HorribleSubs (anime)' },
  { value: 'nyaasi', label: 'Nyaa (anime)' },
  { value: 'animetosho', label: 'AnimeTosho (anime)' },
  { value: 'tokyotosho', label: 'TokyoTosho (anime)' },
  { value: 'anidex', label: 'AniDex (anime)' },
  { value: 'nekobt', label: 'NekoBT (anime)' },
  { value: 'rutor', label: 'Rutor (russo)' },
  { value: 'rutracker', label: 'RuTracker (russo)' },
  { value: 'comando', label: 'Comando (portoghese)' },
  { value: 'bludv', label: 'BluDV (portoghese)' },
  { value: 'micoleaodublado', label: 'MicoLeaoDublado (portoghese)' },
  { value: 'torrent9', label: 'Torrent9 (francese)' },
  { value: 'ilcorsaronero', label: 'Il Corsaro Nero (italiano)' },
  { value: 'mejortorrent', label: 'MejorTorrent (spagnolo)' },
  { value: 'wolfmax4k', label: 'Wolfmax4K (spagnolo)' },
  { value: 'cinecalidad', label: 'CineCalidad (spagnolo)' },
  { value: 'besttorrents', label: 'BestTorrents' }
]

export const TORRENTIO_SORT: Array<Option & { help: string }> = [
  { value: 'qualitysize', label: 'Qualità, poi dimensione', help: 'Prima i video di qualità più alta, a parità i più grandi. Consigliato.' },
  { value: 'quality', label: 'Qualità, poi seeders', help: 'Prima la qualità più alta, poi le fonti più “vive”.' },
  { value: 'seeders', label: 'Fonti più veloci', help: 'Prima quelli con più condivisioni attive.' },
  { value: 'size', label: 'Dimensione', help: 'Prima i file più grandi.' }
]

export const TORRENTIO_LANGUAGES: Option[] = [
  { value: 'italian', label: 'Italiano' },
  { value: 'spanish', label: 'Spagnolo' },
  { value: 'french', label: 'Francese' },
  { value: 'german', label: 'Tedesco' },
  { value: 'portuguese', label: 'Portoghese' },
  { value: 'latino', label: 'Spagnolo latino' },
  { value: 'russian', label: 'Russo' },
  { value: 'japanese', label: 'Giapponese' },
  { value: 'korean', label: 'Coreano' },
  { value: 'chinese', label: 'Cinese' },
  { value: 'taiwanese', label: 'Taiwanese' },
  { value: 'dutch', label: 'Olandese' },
  { value: 'hindi', label: 'Hindi' },
  { value: 'telugu', label: 'Telugu' },
  { value: 'tamil', label: 'Tamil' },
  { value: 'polish', label: 'Polacco' },
  { value: 'lithuanian', label: 'Lituano' },
  { value: 'latvian', label: 'Lettone' },
  { value: 'estonian', label: 'Estone' },
  { value: 'czech', label: 'Ceco' },
  { value: 'slovakian', label: 'Slovacco' },
  { value: 'slovenian', label: 'Sloveno' },
  { value: 'hungarian', label: 'Ungherese' },
  { value: 'romanian', label: 'Rumeno' },
  { value: 'bulgarian', label: 'Bulgaro' },
  { value: 'serbian', label: 'Serbo' },
  { value: 'croatian', label: 'Croato' },
  { value: 'ukrainian', label: 'Ucraino' },
  { value: 'greek', label: 'Greco' },
  { value: 'danish', label: 'Danese' },
  { value: 'finnish', label: 'Finlandese' },
  { value: 'swedish', label: 'Svedese' },
  { value: 'norwegian', label: 'Norvegese' },
  { value: 'turkish', label: 'Turco' },
  { value: 'arabic', label: 'Arabo' },
  { value: 'persian', label: 'Persiano' },
  { value: 'hebrew', label: 'Ebraico' },
  { value: 'vietnamese', label: 'Vietnamita' },
  { value: 'indonesian', label: 'Indonesiano' },
  { value: 'malay', label: 'Malese' },
  { value: 'thai', label: 'Tailandese' }
]

export const TORRENTIO_QUALITY_FILTER: Option[] = [
  { value: 'cam', label: 'Registrazioni dal cinema (Cam)' },
  { value: 'scr', label: 'Screener (copie di prova)' },
  { value: '480p', label: 'Bassa qualità (480p)' },
  { value: '720p', label: 'HD (720p)' },
  { value: '1080p', label: 'Full HD (1080p)' },
  { value: '4k', label: '4K' },
  { value: 'brremux', label: 'BluRay REMUX' },
  { value: 'hdrall', label: 'Tutti i formati HDR' },
  { value: 'dolbyvision', label: 'Dolby Vision' },
  { value: 'dolbyvisionwithhdr', label: 'Dolby Vision con HDR' },
  { value: 'threed', label: 'Film in 3D' },
  { value: 'nonthreed', label: 'Tutto tranne il 3D' },
  { value: 'other', label: 'Altre qualità' },
  { value: 'unknown', label: 'Qualità sconosciuta' }
]

export const TORRENTIO_DEBRID_OPTIONS: Option[] = [
  { value: 'nodownloadlinks', label: 'Nascondi i link che avviano un download sul debrid' },
  { value: 'nocatalog', label: 'Nascondi il catalogo del debrid' }
]
