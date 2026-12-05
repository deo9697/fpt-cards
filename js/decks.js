import { esc, initials, member } from './core.js';
import { icon } from './icons.js';
import { fptConfirm } from './fpt-feedback.js';
import { canonicalCatalogCardId, validCatalogCardId } from './cards.js';
import { DEFAULT_DECK_BOX_TEMPLATE, DEFAULT_DECK_THEME, DECK_BOX_TEMPLATES, DECK_THEMES, deckThemeOptions, normalizeDeckBoxTemplate, normalizeDeckTheme, preferredDeckArtwork, renderDeckBoxCard, renderDeckBoxVisual, resolveDeckSignature } from './deck-box.js';
import { DECK_ROLES, ROLE_LABELS, DEFAULT_ITERATIONS, deckPool, simulateOpeningHands, exactOpeningHands, chanceAtLeastOne, readDeckRoles, writeDeckRoles } from './deck-stats.js';
import { getGameAdapter } from './games/index.js';
import { splitOnePieceColors } from './games/onepiece/rules.js';
import { deckCardIdentityKey, normalizeDeckCardName, deckUsageIndex, deckNamesForCollectionItem } from './deck-usage.js';
export { deckUsageIndex, deckNamesForCollectionItem };
import { loadDeckImageBackground, renderDeckImagePreview, exportDeckImageBlob, downloadDeckImageBlob, canShareDeckImageBlob, shareDeckImageBlob, createDeckImageCache, DECK_IMAGE_WIDTH, DECK_IMAGE_HEIGHT } from './deck-image-export.js';

// Chiavi di DECK_BOX_TEMPLATES che richiedono uno sblocco (js/cosmetics.js,
// deckbox_<key>) invece di essere sempre disponibili — vedi isDeckBoxUnlocked().
const ARCHETYPE_DECK_BOX_KEYS = new Set(['sacred_beast_orcust', 'mitsurugi', 'skystriker']);

// Sezioni/etichette dipendono dal gioco del mazzo (Main/Extra/Side per YGO,
// Leader/Main/DON!! per One Piece) — mai un elenco fisso, sempre l'adapter.
function sectionsFor(deck) { return getGameAdapter(deck?.game).sections; }
function labelsFor(deck) { return getGameAdapter(deck?.game).labels; }
function todayIsoDate() { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; }
const DRAFTS_KEY = 'fpt-cards-deck-drafts-v1';
const DECK_100_CELEBRATED_KEY = 'fpt-cards-deck-100-celebrated-v1';
const BATTLE_READY_CLAIMED_KEY = 'fpt-cards-title-battle-ready-claimed-v1';
const CARD_TYPE_CACHE_KEY = 'fpt-cards-type-index-v1';
const TYPE_FILTERS = [
  { value: 'all', label: 'Tutte' },
  { value: 'monster', label: 'Mostri' },
  { value: 'spell', label: 'Magie' },
  { value: 'trap', label: 'Trappole' }
];
const TYPE_RANK = { monster: 0, spell: 1, trap: 2, '': 3 };
const ONE_PIECE_KIND_RANK = { character: 0, event: 1, stage: 2 };
const SORT_OPTIONS = [
  { value: 'type', label: 'Tipo', title: 'Ordina per tipo: Mostri dal livello più alto → Magie → Trappole' },
  { value: 'name-asc', label: 'A–Z', title: 'Ordina per nome, A–Z' },
  { value: 'name-desc', label: 'Z–A', title: 'Ordina per nome, Z–A' },
  { value: 'qty-desc', label: 'Copie', title: 'Ordina per quantità, più copie prima' },
  { value: 'manual', label: 'Manuale', title: 'Tieni premuta una carta e trascinala per riordinarla' }
];
// One Piece non ha Mostri/Magie/Trappole: "Tipo" non ha senso, al suo posto
// c'è "Costo" (crescente) — ed è anche il default all'apertura del mazzo,
// non solo un'opzione da scegliere (richiesta utente 2026-09-10).
const ONE_PIECE_SORT_OPTIONS = [
  { value: 'cost-asc', label: 'Costo', title: 'Character → Event → Stage, ognuno dal costo più basso al più alto' },
  { value: 'name-asc', label: 'A–Z', title: 'Ordina per nome, A–Z' },
  { value: 'name-desc', label: 'Z–A', title: 'Ordina per nome, Z–A' },
  { value: 'qty-desc', label: 'Copie', title: 'Ordina per quantità, più copie prima' },
  { value: 'manual', label: 'Manuale', title: 'Tieni premuta una carta e trascinala per riordinarla' }
];
function sortOptionsFor(game) { return game === 'onepiece' ? ONE_PIECE_SORT_OPTIONS : SORT_OPTIONS; }
const BAN_LABELS = { limited: 'Limitata a 1 copia', 'semi-limited': 'Semi-limitata a 2 copie', forbidden: 'Proibita' };

export class DeckController {
  constructor({ api, getState, searchCards, findCard, findCardById, cardTypesByIds, cardLevelsByIds, tcgBanlistStatuses, isOnline, onRender, onToast, onLoansChanged, getCosmetics } = {}) {
    Object.assign(this, { api, getState, searchCards, findCard, findCardById, cardTypesByIds, cardLevelsByIds, tcgBanlistStatuses, isOnline, onRender, onToast, onLoansChanged, getCosmetics });
    this.cardLevels = {}; this.cardFrames = {}; this.levelsRequest = null;
    this.searchExpanded = false; this.resultFilter = 'all'; this.resultPeek = -1; this.resultsScroll = 0; this.resultDrag = null;
    if (typeof document !== 'undefined') this.installResultDrag();
    this.activeId = ''; this.previewId = ''; this.screen = 'gallery'; this.targetSection = 'main'; this.searchResults = []; this.searchQuery = ''; this.searchOpen = false; this.searchTimer = 0; this.searchRevision = 0; this.importOpen = false; this.coverPickerOpen = false; this.printingPicker = null; this.busy = false; this.error = ''; this.loadInFlight = null;
    // Import/export OPTCGSim (P1.1) sono un flusso a parte dal generico YDK,
    // non lo riusano: formati e logiche di risoluzione troppo diversi.
    this.optcgImportOpen = false; this.optcgImportBusy = false; this.optcgImportResult = null;
    this.scope = 'mine'; this.teamDecksAll = []; this.teamDetailId = ''; this.teamLoadInFlight = null; this.teamError = ''; this.teamLoaded = false; this.teamMemberFilter = '';
    this.activeSection = 'main'; this.cardTypeFilter = 'all'; this.cardSort = 'type'; this.selectedCard = null; this.missingPanelOpen = false; this.moreMenuOpen = false;
    // Decklist Image Generator: stato solo-UI, mai persistito col mazzo.
    // imageExportCache vive per l'intera sessione del controller (non per
    // singola apertura) così più export consecutivi non riscaricano mai lo
    // stesso artwork. imageExportCanvas traccia l'elemento <canvas> montato
    // per accorgersi quando onRender() lo ricrea (innerHTML replace) e
    // servirebbe un ridisegno — mai un dato di stato del mazzo.
    this.imageExportOpen = false; this.imageExportBusy = false; this.imageExportError = ''; this.imageExportCanvas = null;
    // Stile 'arena' (predefinito) o 'list'; evento/piazzamento/data restano
    // per tutta la sessione, così più mazzi dello stesso torneo non vanno
    // riscritti ogni volta.
    this.imageExportStyle = 'arena';
    this.imageExportDetails = { event: '', place: '', date: todayIsoDate() };
    this.imageExportRedraw = null;
    // Statistiche mano: mano da 5 (vai primo) o 6 (vai secondo); risultati in
    // cache finché ruoli, carte e mano non cambiano.
    this.statsOpen = false; this.statsHandSize = 5; this.statsCache = null;
    // model/layout dell'ultima preview disegnata: servono a exportDeckImageBlob
    // per un eventuale ultimo redraw dopo aver atteso le immagini ancora
    // pendenti, senza ricalcolare nulla (mai una seconda normalizzazione).
    this.imageExportModel = null; this.imageExportLayout = null;
    this.imageExportCache = createDeckImageCache();
    // Scelta prestatore + "già concordato" per riga di carta mancante: transiente,
    // non fa parte dello stato del mazzo, si azzera quando il pannello si chiude.
    this.missingRowChoices = new Map();
    // Filtri catalogo One Piece (P1.0.1): Espansione è sempre manuale, Colore
    // parte "automatico" sui colori del Leader finché l'utente non tocca un
    // chip (catalogColorsTouched) — a quel punto diventa un set esplicito.
    this.catalogExpansion = 'all'; this.catalogColors = new Set(); this.catalogColorsTouched = false;
    this.cardTypes = readTypeCache(); this.typesLoading = false;
    // Costo carte One Piece (per l'ordinamento "Costo", default del Main
    // Deck): non è cache-su-disco come cardTypes, si risolve al volo ad ogni
    // apertura mazzo — dataset piccolo, nessun bisogno di persisterlo.
    this.cardCosts = {}; this.cardKinds = {}; this.costsLoading = false;
    // La ricerca carte del deck editor resta aperta finché non la chiudi
    // esplicitamente (X o indietro) — selezionare una carta da aggiungere
    // NON la chiude più, così se ne possono aggiungere più di seguito
    // senza ridigitare la query ogni volta.
    if (typeof window !== 'undefined') window.addEventListener('popstate', event => { if (!event.state?.deckSearch && this.searchOpen) { this.closeSearch(); this.onRender?.(); } });
  }
  get state() { return this.getState(); }
  get decks() { return (this.state.decks || []).filter(deck => deck.game === this.state.game); }
  get teamDecks() { return (this.teamDecksAll || []).filter(deck => deck.game === this.state.game); }
  active() { return this.decks.find(deck => deck.id === this.activeId) || this.decks[0] || null; }
  activeTeamDeck() { return this.teamDecks.find(deck => deck.id === this.teamDetailId) || null; }
  async load() { if (this.loadInFlight) return this.loadInFlight; const request = (async () => { let remote = [], failure = null; try { remote = (await this.api.decks() || []).map(mapDeck); } catch (error) { failure = error; remote = this.state.decks || []; } const local = readDrafts().filter(deck => deck.ownerSlug === this.state.currentUser), merged = new Map(remote.map(deck => [deck.id, deck])); for (const draft of local) if (draft.dirty || !draft.persisted) merged.set(draft.id, draft); this.state.decks = [...merged.values()]; await this.refreshTcgBanlist(); if (!this.decks.some(deck => deck.id === this.activeId)) this.activeId = this.decks[0]?.id || ''; if (!this.decks.some(deck => deck.id === this.previewId)) this.previewId = this.activeId; if (failure) throw failure; return this.state.decks; })(); this.loadInFlight = request; try { return await request; } finally { if (this.loadInFlight === request) this.loadInFlight = null; } }
  async loadTeam() { if (this.teamLoadInFlight) return this.teamLoadInFlight; const request = (async () => { try { this.teamDecksAll = (await this.api.teamDecks() || []).map(mapTeamDeck); this.teamError = ''; } catch (error) { this.teamError = error.message || 'Mazzi del team non disponibili'; } finally { this.teamLoaded = true; } return this.teamDecksAll; })(); this.teamLoadInFlight = request; try { return await request; } finally { if (this.teamLoadInFlight === request) this.teamLoadInFlight = null; } }
  async refreshTcgBanlist() { if (!this.tcgBanlistStatuses || !(this.state.decks || []).some(deck => deck.game === 'yugioh')) return; const statuses = await this.tcgBanlistStatuses(); if (!statuses) return; for (const deck of this.state.decks || []) { if (deck.game !== 'yugioh') continue; for (const card of deck.cards || []) card.banTcg = statuses[String(card.catalogCardId)] || ''; } }
  view() { const deck = this.active(), detail = this.screen === 'detail' && deck, teamDeck = this.screen === 'team-detail' ? this.activeTeamDeck() : null; return `<section class="page-stack deck-page ${detail || teamDeck ? 'is-editor' : 'is-gallery'}">${this.error ? `<div class="connection-banner error">${esc(this.error)}</div>` : ''}${teamDeck ? this.teamDetailView(teamDeck) : detail ? this.detailView(deck) : this.galleryView()}${this.importOpen ? this.importView() : ''}${this.optcgImportOpen ? this.optcgImportView() : ''}${this.coverPickerOpen && deck ? this.coverPickerView(deck) : ''}${this.printingPicker ? this.printingPickerView() : ''}${this.imageExportOpen && deck ? this.imageExportView(deck) : ''}${this.statsOpen && detail ? this.statsView(deck) : ''}</section>`; }
  galleryView() {
    const scope = this.scope, mineCount = this.decks.length, teamCount = this.teamDecks.length;
    const tabs = `<div class="tabs" role="tablist" aria-label="Ambito mazzi"><button type="button" data-deck-scope="mine" class="${scope === 'mine' ? 'active' : ''}" role="tab" aria-selected="${scope === 'mine'}">I miei mazzi <span>${mineCount}</span></button><button type="button" data-deck-scope="team" class="${scope === 'team' ? 'active' : ''}" role="tab" aria-selected="${scope === 'team'}">Mazzi del team <span>${teamCount}</span></button></div>`;
    if (scope === 'team') return this.teamGalleryView(tabs);
    const decks = this.decks, preview = decks.find(deck => deck.id === this.previewId) || decks[0] || null;
    const isOnePiece = this.state.game === 'onepiece';
    return `<header class="deck-hero deck-gallery-hero"><div><span class="eyebrow">Mazzi</span><h1>Scegli il tuo mazzo</h1><p>La tua strategia, il tuo stile. Prepara il mazzo per la prossima sfida.</p></div><div class="deck-hero-actions"><button class="btn" data-deck-new>${icon('plus')} Nuovo mazzo</button>${isOnePiece ? `<button class="btn secondary" data-deck-optcg-import-new>${icon('logout')} Importa da OPTCGSim</button>` : `<button class="btn secondary" data-deck-import-new>${icon('logout')} Importa lista / YDK</button>`}</div></header>${tabs}${decks.length ? `<div class="deck-gallery-layout"><div class="deck-box-grid" aria-label="I tuoi mazzi">${decks.map(deck => this.galleryCard(deck, deck.id === preview?.id)).join('')}</div>${preview ? this.galleryPreview(preview) : ''}</div>` : this.emptyView()}`;
  }
  teamGalleryView(tabs) {
    const allDecks = this.teamDecks;
    const owners = [...new Map(allDecks.map(deck => [deck.ownerSlug, deck.ownerName])).entries()]
      .map(([slug, name]) => ({ slug, name, count: allDecks.filter(deck => deck.ownerSlug === slug).length }))
      .sort((a, b) => a.name.localeCompare(b.name, 'it'));
    // Default to a single member's decks instead of dumping everyone's mazzi
    // in one flat grid — heal the selection if it points at a member who no
    // longer has decks for the current game (or was never set).
    if (this.teamMemberFilter !== 'all' && !owners.some(owner => owner.slug === this.teamMemberFilter)) this.teamMemberFilter = owners[0]?.slug || '';
    const decks = this.teamMemberFilter === 'all' ? allDecks : allDecks.filter(deck => deck.ownerSlug === this.teamMemberFilter);
    const loading = this.teamLoadInFlight && !this.teamLoaded;
    const chips = owners.length ? `<div class="deck-mh-chip-scroll team-member-chips" role="group" aria-label="Membro del team">${owners.map(owner => `<button type="button" class="chip ${this.teamMemberFilter === owner.slug ? 'active' : ''}" data-deck-team-member="${esc(owner.slug)}" aria-pressed="${this.teamMemberFilter === owner.slug}"><i class="mini-avatar member-${esc(owner.slug)}">${initials(owner.name)}</i>${esc(owner.name)} <b>${owner.count}</b></button>`).join('')}${owners.length > 1 ? `<button type="button" class="chip ${this.teamMemberFilter === 'all' ? 'active' : ''}" data-deck-team-member="all" aria-pressed="${this.teamMemberFilter === 'all'}">Tutti <b>${allDecks.length}</b></button>` : ''}</div>` : '';
    const body = loading
      ? `<div class="deck-team-loading"><span class="loading-spinner"></span> Carico i mazzi del team…</div>`
      : chips
        ? `${chips}${decks.length ? `<div class="deck-box-grid" aria-label="Mazzi del team">${decks.map(deck => renderDeckBoxCard(deck, { mode:'team', ownerName:deck.ownerName, availability: deckAvailability(deck, this.state.collection, this.state.currentUser, { ownerSlug:deck.ownerSlug, loans:this.state.loans }).percent })).join('')}</div>` : `<section class="surface deck-empty">${icon('team')}<h2>Nessun mazzo qui</h2><p>Questo membro non ha ancora mazzi per questo gioco.</p></section>`}`
        : `<section class="surface deck-empty">${icon('team')}<h2>Nessun mazzo condiviso</h2><p>I mazzi salvati dagli altri membri del team appariranno qui.</p></section>`;
    return `<header class="deck-hero deck-gallery-hero"><div><span class="eyebrow">Mazzi</span><h1>Mazzi del team</h1><p>Scegli un membro per sfogliare i suoi mazzi, in sola lettura.</p></div></header>${tabs}${this.teamError ? `<div class="connection-banner error">${esc(this.teamError)}</div>` : ''}${body}`;
  }
  galleryCard(deck, selected = false) { const report = deckAvailability(deck, this.state.collection, this.state.currentUser, { loans:this.state.loans }); return renderDeckBoxCard(deck, { availability: report.percent, selected, celebrate: this.checkDeck100Celebration(deck.id, report.percent) }); }
  // Il video/audio del deck box al 100% deve partire una volta sola, esattamente
  // quando il mazzo raggiunge il completamento — non ogni volta che lo si
  // riguarda. Un set persistito in localStorage ricorda quali mazzi hanno già
  // festeggiato: la prima volta che un mazzo tocca il 100% viene marcato subito
  // (prima ancora che l'utente lo veda), così anche un secondo render nella
  // stessa sessione non lo fa ripartire. Se scende sotto il 100% viene tolto
  // dal set, così un futuro nuovo 100% festeggia di nuovo.
  checkDeck100Celebration(deckId, percent) {
    const celebrated = readCelebratedDecks();
    if (percent !== 100) { if (celebrated.has(deckId)) { celebrated.delete(deckId); writeCelebratedDecks(celebrated); } return false; }
    if (celebrated.has(deckId)) return false;
    celebrated.add(deckId); writeCelebratedDecks(celebrated); return true;
  }
  // Titolo "easter egg" Battle Ready (vedi js/cosmetics.js): claim_cosmetic è
  // idempotente lato server, ma il toast di sblocco deve comparire una volta
  // sola nella vita del membro, non ad ogni ri-celebrazione dello stesso o di
  // un altro mazzo — da qui il guard locale, separato da quello per-mazzo
  // di checkDeck100Celebration.
  claimBattleReadyTitle() {
    let claimed; try { claimed = localStorage.getItem(BATTLE_READY_CLAIMED_KEY) === '1'; } catch { claimed = false; }
    this.api.claimCosmetic('title_battle_ready').then(() => {
      if (claimed) return;
      try { localStorage.setItem(BATTLE_READY_CLAIMED_KEY, '1'); } catch {}
      this.onToast?.('Titolo sbloccato: Battle Ready');
    }).catch(() => {});
  }
  galleryPreview(deck) { const report = deckAvailability(deck, this.state.collection, this.state.currentUser, { loans:this.state.loans }), total = deck.cards.reduce((sum, item) => sum + item.quantity, 0); return `<aside class="deck-gallery-preview surface" aria-label="Anteprima ${esc(deck.name)}"><span class="eyebrow">Mazzo selezionato</span>${renderDeckBoxVisual(deck)}<h2>${esc(deck.name)}</h2><p>${deck.dirty ? 'Bozza salvata sul dispositivo' : `Formato: ${esc(deck.format || 'TCG Avanzato')}`}</p><div class="deck-preview-counts"><span><small>Totale</small><b>${total}</b></span>${sectionsFor(deck).map(section => `<span><small>${esc(labelsFor(deck)[section].replace(' Deck', ''))}</small><b>${sectionTotal(deck, section)}</b></span>`).join('')}</div><div class="deck-preview-ready"><span><small>Disponibilità personale</small><strong>${report.percent}%</strong></span><i style="--ready:${report.percent}"></i></div><button class="btn wide" data-deck-open="${esc(deck.id)}">Apri mazzo ${icon('arrow')}</button></aside>`; }
  teamDetailView(deck) {
    const report = deckAvailability(deck, this.state.collection, this.state.currentUser, { ownerSlug:deck.ownerSlug, loans:this.state.loans }), total = deck.cards.reduce((sum, item) => sum + item.quantity, 0);
    const sheetCard = this.selectedCard ? deck.cards.find(item => item.catalogCardId === this.selectedCard.catalogCardId && item.section === this.selectedCard.section && (item.printingId || null) === (this.selectedCard.printingId || null)) : null;
    if (this.selectedCard && !sheetCard) this.selectedCard = null;
    const isOnePiece = deck.game === 'onepiece';
    return `<div class="deck-mobile">
      ${this.teamEditorHeader(deck, total, report)}
      ${isOnePiece ? this.leaderHero(deck, { readonly:true }) : `<div class="deck-mh-tabs" role="tablist" aria-label="Sezioni mazzo">${sectionsFor(deck).map(section => `<button type="button" data-deck-section="${section}" class="${this.activeSection === section ? 'active' : ''}" role="tab" aria-selected="${this.activeSection === section}">${labelsFor(deck)[section].replace(' Deck', '')} <i>${sectionTotal(deck, section)}</i></button>`).join('')}</div>`}
      ${deck.game === 'yugioh' ? `<div class="deck-mh-filters" role="group" aria-label="Filtra e ordina"><div class="deck-mh-chip-scroll">${this.typeChips(deck)}</div>${this.sortButton(deck)}</div>${this.typesLoading ? '<div class="deck-mh-types-loading"><span class="loading-spinner"></span> Sto identificando i tipi delle carte…</div>' : ''}` : isOnePiece ? `<div class="deck-mh-filters" role="group" aria-label="Ordina">${this.sortButton(deck)}</div>${this.costsLoading && this.cardSort === 'cost-asc' ? '<div class="deck-mh-types-loading"><span class="loading-spinner"></span> Sto calcolando i costi…</div>' : this.cardSort === 'manual' ? '<div class="data-note deck-manual-sort-hint">Tieni premuta una carta e trascinala per riordinarla</div>' : ''}` : ''}
      ${isOnePiece ? `<div class="section-head"><h2>Main Deck</h2><small>${sectionTotal(deck, 'main')}/50</small></div>` : ''}
      ${this.sectionGrid(deck, report)}
      ${sheetCard ? this.cardSheet(sheetCard, report, deck, { readonly:true }) : this.availabilityPeek(report)}
      ${this.missingPanelOpen ? this.missingOverlay(report, { readonly:true, ownerName:deck.ownerName }) : ''}
    </div>`;
  }
  teamEditorHeader(deck, total, report) {
    return `<header class="deck-mh-head">
      <button type="button" class="deck-mh-icon" data-deck-gallery aria-label="Torna alla scelta dei mazzi">${icon('arrow')}</button>
      <span class="deck-mh-title"><small>Mazzo di ${esc(deck.ownerName)} · sola lettura</small><strong class="deck-mh-title-static">${esc(deck.name)}</strong></span>
    </header>
    <div class="deck-mh-stats">${this.sectionStats(deck)}
      <div class="c-ready"><small>Pronto</small><b>${report.percent}%</b></div>
    </div>${this.legalityBadge(deck)}`;
  }
  // Riusa le classi c-main/c-extra/c-side (e la loro griglia a 5 colonne) per
  // qualunque gioco: cambiano solo etichetta e conteggio mostrato.
  sectionStats(deck) {
    if (deck.game !== 'onepiece') return `
      <div class="c-total"><small>Totale</small><b>${sectionTotal(deck, 'main') + sectionTotal(deck, 'extra') + sectionTotal(deck, 'side')}</b></div>
      <div class="c-main"><small>Main</small><b>${sectionTotal(deck, 'main')}</b></div>
      <div class="c-extra"><small>Extra</small><b>${sectionTotal(deck, 'extra')}</b></div>
      <div class="c-side"><small>Side</small><b>${sectionTotal(deck, 'side')}</b></div>`;
    const { counts } = getGameAdapter('onepiece').validateDeck(deck);
    return `
      <div class="c-total"><small>Leader</small><b>${counts.leader.count}/${counts.leader.target}${counts.leader.count === counts.leader.target ? ' ✓' : ''}</b></div>
      <div class="c-main"><small>Main</small><b>${counts.main.count}/${counts.main.target}</b></div>
      <div class="c-side"><small>Totale</small><b>${counts.leader.count + counts.main.count}</b></div>`;
  }
  legalityBadge(deck) {
    if (deck.game !== 'onepiece') return '';
    const { valid, errors } = getGameAdapter('onepiece').validateDeck(deck);
    if (valid) return `<span class="badge ok deck-legality-badge">✓ Mazzo regolare</span>`;
    return `<div class="data-note warning deck-legality-note"><div><strong>${errors.length} ${errors.length === 1 ? 'problema' : 'problemi'} da correggere</strong><ul>${errors.map(error => `<li>${esc(error)}</li>`).join('')}</ul></div></div>`;
  }
  detailView(deck) { return this.editor(deck); }
  emptyView() { return `<section class="surface deck-empty">${icon('deck')}<h2>Il tuo primo mazzo parte da qui</h2><p>Aggiungi le carte dal catalogo oppure importa un file .ydk o una lista testuale.</p><button class="btn" data-deck-new>${icon('plus')} Crea mazzo</button></section>`; }
  editor(deck) {
    const report = deckAvailability(deck, this.state.collection, this.state.currentUser, { loans:this.state.loans }), total = deck.cards.reduce((sum, item) => sum + item.quantity, 0);
    const sheetCard = this.selectedCard ? deck.cards.find(item => item.catalogCardId === this.selectedCard.catalogCardId && item.section === this.selectedCard.section && (item.printingId || null) === (this.selectedCard.printingId || null)) : null;
    if (this.selectedCard && !sheetCard) this.selectedCard = null;
    const isOnePiece = deck.game === 'onepiece';
    return `<div class="deck-mobile ${this.searchOpen ? 'search-open' : ''}">
      ${this.editorHeader(deck, total, report)}
      ${this.searchSheet(deck)}
      ${isOnePiece ? this.leaderHero(deck) : `<div class="deck-mh-tabs" role="tablist" aria-label="Sezioni mazzo">${sectionsFor(deck).map(section => `<button type="button" data-deck-section="${section}" class="${this.activeSection === section ? 'active' : ''}" role="tab" aria-selected="${this.activeSection === section}">${labelsFor(deck)[section].replace(' Deck', '')} <i>${sectionTotal(deck, section)}</i></button>`).join('')}</div>`}
      ${deck.game === 'yugioh' ? `<div class="deck-mh-filters" role="group" aria-label="Filtra e ordina"><div class="deck-mh-chip-scroll">${this.typeChips(deck)}</div>${this.sortButton(deck)}</div>${this.typesLoading ? '<div class="deck-mh-types-loading"><span class="loading-spinner"></span> Sto identificando i tipi delle carte…</div>' : ''}` : isOnePiece ? `<div class="deck-mh-filters" role="group" aria-label="Ordina">${this.sortButton(deck)}</div>${this.costsLoading && this.cardSort === 'cost-asc' ? '<div class="deck-mh-types-loading"><span class="loading-spinner"></span> Sto calcolando i costi…</div>' : this.cardSort === 'manual' ? '<div class="data-note deck-manual-sort-hint">Tieni premuta una carta e trascinala per riordinarla</div>' : ''}` : ''}
      ${isOnePiece ? `<div class="section-head"><h2>Main Deck</h2><small>${sectionTotal(deck, 'main')}/50</small></div>` : ''}
      ${this.sectionGrid(deck, report)}
      ${sheetCard ? this.cardSheet(sheetCard, report, deck) : this.availabilityPeek(report)}
      ${this.moreMenuOpen ? this.moreMenu(deck) : ''}
      ${this.missingPanelOpen ? this.missingOverlay(report) : ''}
    </div>`;
  }
  // Leader "hero" pinnata sopra la griglia Main (P1.0, opzione A scelta
  // dall'utente dopo il mockup): niente più tab dedicato, il Leader resta
  // sempre visibile. "Cambia" targetizza la ricerca generica sul Leader
  // invece che sul Main; tappare la card apre il dettaglio (stepper/rimuovi)
  // come una qualunque altra carta del mazzo.
  leaderHero(deck, { readonly = false } = {}) {
    const leader = deck.cards.find(item => item.section === 'leader');
    if (!leader) return `<div class="leader-hero leader-hero-empty">
      <span class="leader-hero-art">${icon('card')}</span>
      <span class="leader-hero-copy"><small>Leader</small><strong>Nessuno scelto</strong></span>
      ${readonly ? '' : `<button type="button" class="leader-change" data-deck-pick-leader>Scegli</button>`}
    </div>`;
    return `<div class="leader-hero">
      <button type="button" class="leader-hero-main" data-deck-card-select="${esc(leader.catalogCardId)}" data-deck-card-select-section="leader" data-deck-card-select-printing="${esc(leader.printingId || '')}">
        <span class="leader-hero-art">${leader.imageUrl ? `<img src="${esc(leader.imageUrl)}" alt="">` : icon('card')}</span>
        <span class="leader-hero-copy"><small>Leader</small><strong>${esc(leader.cardName)}</strong>${onePieceColorList(leader.colors).length ? `<span class="leader-hero-meta">${onePieceColorList(leader.colors).map(color => `<i class="leader-color-dot ${esc(String(color).toLowerCase())}" title="${esc(colorLabel(color))}"></i>`).join('')}</span>` : ''}</span>
      </button>
      ${readonly ? '' : `<button type="button" class="leader-change" data-deck-pick-leader>Cambia</button>`}
    </div>`;
  }
  editorHeader(deck, total, report) {
    return `<header class="deck-mh-head">
      <button type="button" class="deck-mh-icon" data-deck-gallery aria-label="Torna alla scelta dei mazzi">${icon('arrow')}</button>
      <span class="deck-mh-title"><small>Editor mazzo</small><input data-deck-name value="${esc(deck.name)}" maxlength="80" aria-label="Nome mazzo"></span>
      <button type="button" class="btn secondary small" data-deck-save ${this.busy ? 'disabled' : ''}>${this.busy ? 'Salvataggio…' : 'Salva'}</button>
      <button type="button" class="deck-mh-icon" data-deck-more aria-label="Altre azioni" aria-expanded="${this.moreMenuOpen}">${icon('more')}</button>
    </header>
    <div class="deck-mh-stats">${this.sectionStats(deck)}
      <div class="c-ready"><small>Pronto</small><b>${report.percent}%</b></div>
    </div>${this.legalityBadge(deck)}`;
  }
  sectionGrid(deck, report) {
    // One Piece non ha più un tab attivo da seguire (P1.0): la griglia mostra
    // sempre il Main, Leader e DON!! vivono altrove (hero card / riepilogo).
    const section = deck.game === 'onepiece' ? 'main' : this.activeSection;
    const cards = this.sortCards(deck.cards.filter(item => item.section === section && this.matchesTypeFilter(item)));
    if (!cards.length) return `<div class="deck-section-empty">${icon('card')}<span>Nessuna carta${this.cardTypeFilter !== 'all' ? ' per questo filtro' : ' in questa sezione'}</span></div>`;
    return `<div class="deck-mobile-grid">${cards.map(item => this.cardTile(item, report)).join('')}</div>`;
  }
  matchesTypeFilter(item) { return this.cardTypeFilter === 'all' || this.cardTypes[item.catalogCardId] === this.cardTypeFilter; }
  typeChips(deck) {
    const sectionCards = deck.cards.filter(item => item.section === this.activeSection);
    const counts = { monster: 0, spell: 0, trap: 0 };
    for (const item of sectionCards) { const type = this.cardTypes[item.catalogCardId]; if (type in counts) counts[type] += item.quantity; }
    return TYPE_FILTERS.map(f => `<button type="button" class="chip ${f.value !== 'all' ? `deck-type-chip ${f.value}` : ''} ${this.cardTypeFilter === f.value ? 'active' : ''}" data-deck-type-filter="${f.value}">${f.value !== 'all' ? '<i class="deck-type-dot"></i>' : ''}${f.label}${f.value !== 'all' ? ` <b>${counts[f.value]}</b>` : ''}</button>`).join('');
  }
  sortButton(deck) {
    const options = sortOptionsFor(deck?.game);
    const current = options.find(option => option.value === this.cardSort) || options[0];
    return `<button type="button" class="deck-mh-sort" data-deck-sort-cycle title="${esc(current.title)} (tocca per cambiare)" aria-label="${esc(current.title)}">${icon('chart')}<span>${esc(current.label)}</span></button>`;
  }
  sortCards(cards) {
    const sorted = [...cards];
    switch (this.cardSort) {
      // Ordine manuale: l'array arriva già nell'ordine voluto dall'utente
      // (deck.cards viene riordinato in place dal drag&drop, vedi
      // reorderCard) — qui non si tocca nulla.
      case 'manual': return sorted;
      // Costo crescente (default One Piece): le carte senza costo risolto
      // (es. Stage, o non ancora sincronizzate) finiscono in fondo per
      // nome invece che mischiate a caso in mezzo alle altre.
      // Character → Event → Stage (richiesta del team 2026-11-09), dentro ogni
      // gruppo dal costo più basso. Tipo ancora sconosciuto = come Character,
      // così senza la RPC dei tipi resta il semplice ordine per costo.
      case 'cost-asc': return sorted.sort((a, b) => {
        const kind = item => ONE_PIECE_KIND_RANK[String(this.cardKinds[item.catalogCardId] || '').toLowerCase()] ?? 0;
        const byKind = kind(a) - kind(b);
        if (byKind) return byKind;
        const costA = this.cardCosts[a.catalogCardId], costB = this.cardCosts[b.catalogCardId];
        const rankA = typeof costA === 'number' ? costA : Infinity, rankB = typeof costB === 'number' ? costB : Infinity;
        return rankA - rankB || a.cardName.localeCompare(b.cardName, 'it');
      });
      case 'name-desc': return sorted.sort((a, b) => b.cardName.localeCompare(a.cardName, 'it'));
      case 'qty-desc': return sorted.sort((a, b) => b.quantity - a.quantity || a.cardName.localeCompare(b.cardName, 'it'));
      case 'name-asc': return sorted.sort((a, b) => a.cardName.localeCompare(b.cardName, 'it'));
      // Tipo (default Yu-Gi-Oh): Mostri → Magie → Trappole; i mostri dal
      // Livello/Rango/Link più alto al più basso, a parità per nome. Un mostro
      // con livello non ancora noto sta dopo gli altri mostri.
      default: return sorted.sort((a, b) => {
        const typeA = this.cardTypes[a.catalogCardId] || '', typeB = this.cardTypes[b.catalogCardId] || '';
        const rank = (TYPE_RANK[typeA] ?? 3) - (TYPE_RANK[typeB] ?? 3);
        if (rank) return rank;
        if (typeA === 'monster') {
          // Extra Deck: Fusione → Synchro → Xyz → Link (richiesta del team 2026-11-10),
          // poi dal livello/rango/link più alto dentro ogni gruppo.
          if (a.section === 'extra' && b.section === 'extra') {
            const byFrame = extraDeckRank(this.cardFrames[a.catalogCardId]) - extraDeckRank(this.cardFrames[b.catalogCardId]);
            if (byFrame) return byFrame;
          }
          const levelA = this.cardLevels[a.catalogCardId], levelB = this.cardLevels[b.catalogCardId];
          const byLevel = (typeof levelB === 'number' ? levelB : -1) - (typeof levelA === 'number' ? levelA : -1);
          if (byLevel) return byLevel;
        }
        return a.cardName.localeCompare(b.cardName, 'it');
      });
    }
  }
  cardTile(item, report) {
    const selected = this.selectedCard && this.selectedCard.catalogCardId === item.catalogCardId && this.selectedCard.section === item.section && (this.selectedCard.printingId || null) === (item.printingId || null);
    const info = report?.perCard.get(deckCardIdentityKey(item));
    // Più printing della stessa carta logica (regular/parallel, Fase 4.1)
    // diventano più tile distinte in griglia: data-deck-card-select-printing
    // è ciò che le distingue quando si seleziona/modifica/rimuove.
    return `<button type="button" class="deck-tile ${selected ? 'selected' : ''} ${this.cardSort === 'manual' ? 'manual-sort' : ''}" data-card-type="${esc(this.cardTypes[item.catalogCardId] || '')}" data-deck-card-select="${esc(item.catalogCardId)}" data-deck-card-select-section="${item.section}" data-deck-card-select-printing="${esc(item.printingId || '')}" aria-label="${esc(item.cardName)}, quantità ${item.quantity}"><span class="deck-tile-art">${item.imageUrl ? `<img src="${esc(deckTileImage(item.imageUrl))}" alt="" loading="lazy" decoding="async">` : icon('card')}${restrictionBadge(item.banTcg)}${info?.borrowed > 0 ? `<i class="deck-loan-badge" title="In prestito">${icon('swap')}</i>` : ''}<b>${item.quantity}</b></span></button>`;
  }
  cardSheet(item, report, deck, { readonly = false } = {}) {
    // DON!! non è più raggiungibile dalla griglia (P1.0, gestito in automatico):
    // non ha senso offrirlo come destinazione di uno spostamento manuale.
    const otherSections = sectionsFor(deck).filter(section => section !== item.section);
    const info = report?.perCard.get(deckCardIdentityKey(item));
    return `<div class="deck-sheet" role="dialog" aria-label="Dettaglio carta ${esc(item.cardName)}">
      <button type="button" class="deck-sheet-close" data-deck-sheet-close aria-label="Chiudi dettaglio">${icon('arrow')}</button>
      <div class="deck-sheet-body">
        <span class="deck-sheet-art">${item.imageUrl ? `<img src="${esc(item.imageUrl)}" alt="">` : icon('card')}</span>
        <span class="deck-sheet-copy"><strong>${esc(item.cardName)}</strong><small>${labelsFor(deck)[item.section]}${item.printingSetCode ? ` · ${esc(item.printingSetCode)}` : ''}</small>${item.banTcg ? `<i class="deck-sheet-badge ${item.banTcg}">${esc(BAN_LABELS[item.banTcg] || '')}</i>` : ''}${info?.borrowed > 0 ? `<i class="deck-sheet-badge loan">${icon('swap')} ${ownershipLabel(info)}</i>` : ''}</span>
      </div>
      <div class="deck-sheet-stepper">${readonly ? '' : `<button type="button" data-deck-sheet-qty="minus" aria-label="Rimuovi una copia">−</button>`}<span>${item.quantity}</span>${readonly ? '' : `<button type="button" data-deck-sheet-qty="plus" aria-label="Aggiungi una copia">+</button>`}</div>
      ${readonly ? '' : `<div class="deck-sheet-actions">${otherSections.map(section => `<button type="button" data-deck-sheet-move="${section}">${icon('swap')} In ${labelsFor(deck)[section].replace(' Deck', '')}</button>`).join('')}<button type="button" data-deck-printing="${esc(item.catalogCardId)}" data-deck-printing-section="${esc(item.section)}">${icon('card')} ${item.printingSetCode ? `${esc(item.printingSetCode)} · ${esc(item.printingRarity || 'Rarità')}` : 'Scegli rarità/edizione'}</button><button type="button" class="danger" data-deck-sheet-remove>${icon('trash')} Rimuovi</button></div>`}
      ${this.availabilityFoot(report)}
    </div>`;
  }
  availabilityFoot(report) { return `<button type="button" class="deck-sheet-foot" data-deck-missing-open><span class="deck-sheet-dot ${report.percent === 100 ? 'ok' : 'warn'}"></span><b>${report.percent}% pronto per il team</b><small>${report.rows.length} ${report.rows.length === 1 ? 'mancante' : 'mancanti'}</small></button>`; }
  availabilityPeek(report) { return `<button type="button" class="deck-peek" data-deck-missing-open aria-label="Apri carte mancanti"><span class="deck-peek-ring" style="--ready:${report.percent}"><i>${report.percent}%</i></span><span class="deck-peek-copy"><b>${report.percent}% pronto per il team</b><small>${report.rows.length} carte mancanti o parziali</small></span><span class="deck-peek-chev">${icon('arrow')}</span></button>`; }
  statsResult(deck) {
    const pool = deckPool(deck.cards, readDeckRoles(deck.id));
    const key = JSON.stringify([this.statsHandSize, pool.entries.map(entry => [entry.id, entry.quantity, entry.role])]);
    if (this.statsCache?.key !== key) {
      const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const sim = simulateOpeningHands(pool, { handSize: this.statsHandSize, iterations: DEFAULT_ITERATIONS });
      const ms = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started);
      this.statsCache = { key, pool, sim, exact: exactOpeningHands(pool, { handSize: this.statsHandSize }), ms };
    }
    return this.statsCache;
  }
  statsView(deck) {
    const { pool, sim, exact, ms } = this.statsResult(deck), hand = this.statsHandSize;
    const pct = value => `${(value * 100).toFixed(1).replace('.', ',')}%`;
    const metric = (label, key, tone, hint) => `<div class="deck-stat ${tone}"><small>${label}</small><b>${pct(sim[key])}</b><span>esatto ${pct(exact[key])}${hint ? ` · ${hint}` : ''}</span></div>`;
    const line = (label, value, exactValue) => `<div class="deck-stat-line"><span>${label}</span><b>${value}</b>${exactValue ? `<small>esatto ${exactValue}</small>` : ''}</div>`;
    const short = { starter: 'S', extender: 'E', handtrap: 'HT', brick: 'B' };
    const rows = pool.entries.map(entry => `<div class="deck-stat-card ${entry.role || 'none'}">
      <span class="deck-stat-thumb">${entry.imageUrl ? `<img src="${esc(entry.imageUrl)}" alt="" loading="lazy">` : icon('card')}<b>${entry.quantity}</b></span>
      <span class="deck-stat-name"><b>${esc(entry.cardName)}</b><small>${pct(chanceAtLeastOne(pool.size, entry.quantity, Math.min(hand, pool.size)))} in mano</small></span>
      <span class="deck-stat-roles" role="group" aria-label="Ruolo di ${esc(entry.cardName)}">${DECK_ROLES.map(role => `<button type="button" data-deck-stat-role="${esc(entry.id)}" data-role="${role}" aria-pressed="${entry.role === role}" aria-label="${ROLE_LABELS[role]}" title="${ROLE_LABELS[role]}">${short[role]}</button>`).join('')}</span>
    </div>`).join('');
    return `<div class="detail-backdrop deck-dialog-backdrop" data-deck-stats-close><aside class="card-detail deck-stats fpt-sheet" role="dialog" aria-modal="true" aria-label="Statistiche della mano iniziale">
      <span class="fpt-sheet-tab" aria-hidden="true">SIMULATORE // ${DEFAULT_ITERATIONS.toLocaleString('it-IT')} MANI</span>
      <button class="detail-close" data-deck-stats-close aria-label="Chiudi">×</button>
      <h2>Statistiche mano</h2>
      <p class="deck-stats-lede">${DEFAULT_ITERATIONS.toLocaleString('it-IT')} mani mescolate dal Main di ${pool.size} carte. Accanto a ogni valore, quello esatto calcolato con la formula.</p>
      <div class="deck-stats-hand" role="group" aria-label="Mano iniziale"><button type="button" data-deck-stats-hand="5" aria-pressed="${hand === 5}">Vai primo · 5 carte</button><button type="button" data-deck-stats-hand="6" aria-pressed="${hand === 6}">Vai secondo · 6 carte</button></div>
      ${pool.counts.starter ? '' : '<p class="deck-stats-hint">Segna i tuoi starter: tocca <b>S</b> accanto alle carte che da sole avviano il gioco. Le hand trap note le ho già segnate io.</p>'}
      <div class="deck-stats-main">
        ${metric('Mano giocabile', 'playable', 'ok', 'almeno uno starter')}
        ${metric('Brick', 'brick', 'danger', 'nessuno starter')}
        ${metric('Mono hand trap', 'monoHandTrap', 'pink', 'solo interazione, niente starter')}
        ${metric('Mano ideale', 'ideal', 'gold', 'starter + hand trap')}
      </div>
      <div class="deck-stats-more">
        ${line('Almeno 2 hand trap', pct(sim.twoHandTraps), pct(exact.twoHandTraps))}
        ${line('Almeno un brick (carta morta) in mano', pct(sim.anyBrickCard), pct(exact.anyBrickCard))}
        ${line('Mano morta: niente starter, estensori o hand trap', pct(sim.dead), pct(exact.dead))}
        ${line('Starter medi per mano', sim.avgStarters.toFixed(2).replace('.', ','), exact.avgStarters.toFixed(2).replace('.', ','))}
      </div>
      <div class="fpt-cmd-label">Ruoli delle carte</div>
      <p class="deck-stats-counts"><b>S</b> ${pool.counts.starter} · <b>E</b> ${pool.counts.extender} · <b>HT</b> ${pool.counts.handtrap} · <b>B</b> ${pool.counts.brick} · senza ruolo ${pool.counts['']} · su ${pool.size}</p>
      <div class="deck-stats-roles-list">${rows || '<p class="deck-stats-hint">Aggiungi carte al Main per vedere le statistiche.</p>'}</div>
      <small class="deck-stats-foot">Simulazione in ${ms} ms · i ruoli restano salvati su questo dispositivo</small>
    </aside></div>`;
  }
  moreMenu(deck) {
    const signature = resolveDeckSignature(deck), artwork = preferredDeckArtwork(signature);
    const theme = normalizeDeckTheme(deck.deckTheme), counts = sectionsFor(deck).map(section => sectionTotal(deck, section)).join(' · ');
    const command = (attr, glyph, label, hint, extra = '') => `<button type="button" class="fpt-cmd" ${attr} ${extra}><i aria-hidden="true">${glyph}</i><span><b>${label}</b><small>${hint}</small></span><em aria-hidden="true">›</em></button>`;
    return `<div class="detail-backdrop deck-dialog-backdrop" data-deck-more-close><aside class="card-detail deck-more-menu fpt-sheet" role="dialog" aria-modal="true" aria-label="Altre azioni sul mazzo">
      <span class="fpt-sheet-tab" aria-hidden="true">MAZZO // ${esc(String(deck.game === 'onepiece' ? 'OP' : 'YGO'))}</span>
      <button class="detail-close" data-deck-more-close aria-label="Chiudi">×</button>
      <div class="fpt-sheet-hero"><span class="deck-more-box-art">${artwork ? `<img src="${esc(artwork)}" alt="">` : icon('deck')}<b>F.P.T</b></span><div><h2>${esc(deck.name)}</h2><p>${counts} · ${esc(deck.format || 'TCG Avanzato')}<br>${signature ? `Firma: ${esc(signature.cardName)}` : 'Cover F.P.T generica'}</p>
        <div class="fpt-swatches" role="radiogroup" aria-label="Tema Deck Box">${Object.entries(DECK_THEMES).map(([value, option]) => `<button type="button" role="radio" data-deck-theme-swatch="${value}" aria-checked="${value === theme}" aria-label="${esc(option.label)}" style="--swatch:${option.accent}"></button>`).join('')}<small>${esc(DECK_THEMES[theme]?.label || '')}</small></div></div></div>
      <div class="fpt-cmd-label">Deck box e condivisione</div>
      <div class="fpt-cmd-group">
        ${command('data-deck-cover-open', '◆', 'Personalizza Deck Box', 'modello, colore, carta firma')}
        ${command('data-deck-image-open', '▣', 'Genera immagine', 'Arena FPT · Lista torneo')}
        ${command('data-deck-stats-open', '%', 'Statistiche mano', 'brick, starter, hand trap · 200.000 mani')}
      </div>
      <div class="fpt-cmd-label">Lista</div>
      <div class="fpt-cmd-group">
        ${deck.game === 'onepiece' ? `${command('data-deck-optcg-import', '⇣', 'Importa da OPTCGSim', 'una riga per carta, es. 4xOP17-086')}${command('data-deck-optcg-export', '⇡', 'Copia per OPTCGSim', 'lista pronta da incollare')}` : command('data-deck-import', '⇣', 'Importa lista / YDK', 'file .ydk o testo "3 Nome carta"')}
        ${command('data-deck-new', '+', 'Nuovo mazzo', 'parti da zero')}
      </div>
      <button type="button" class="fpt-danger" data-deck-delete ${deck.persisted ? '' : 'disabled'}><span>Elimina mazzo</span><small>${deck.persisted ? 'tieni premuto 1 s o tocca 2 volte' : 'non ancora salvato'}</small><i aria-hidden="true"></i></button>
    </aside></div>`;
  }
  // Decklist Image Generator — modale dedicata, indipendente dall'editor
  // del mazzo (renderDeckImage/js/deck-image-export.js non sa nulla di
  // DeckController). Il canvas resta SEMPRE 1080x1350 reali (requisito
  // esplicito: mai renderizzare a risoluzione inferiore su mobile), scalato
  // solo via CSS (styles.css .deck-image-preview canvas).
  imageExportView(deck) {
    const details = this.imageExportDetails;
    const places = ['', '1° posto', '2° posto', 'Top 4', 'Top 8', 'Top 16', 'Top 32'];
    return `<div class="detail-backdrop deck-dialog-backdrop" data-deck-image-close><aside class="card-detail deck-image-export" role="dialog" aria-modal="true" aria-label="Genera immagine mazzo">
      <button class="detail-close" data-deck-image-close aria-label="Chiudi">×</button>
      <span class="eyebrow">Condividi</span><h2>Genera immagine</h2>
      <div class="deck-image-preview">
        <canvas data-deck-image-canvas width="${DECK_IMAGE_WIDTH}" height="${DECK_IMAGE_HEIGHT}"></canvas>
        <div class="deck-image-loading" data-deck-image-loading ${this.imageExportBusy ? '' : 'hidden'}><span class="loading-spinner"></span> Generazione…</div>
      </div>
      ${this.imageExportError ? `<div class="connection-banner error">${esc(this.imageExportError)}</div>` : ''}
      <div class="deck-image-modes" role="group" aria-label="Stile immagine">
        <button type="button" class="btn secondary ${this.imageExportStyle === 'arena' ? 'active' : ''}" data-deck-image-style="arena">Arena FPT</button>
        <button type="button" class="btn secondary ${this.imageExportStyle === 'list' ? 'active' : ''}" data-deck-image-style="list">Lista torneo</button>
      </div>
      <div class="deck-image-details">
        <label>Evento<input type="text" data-deck-image-detail="event" value="${esc(details.event)}" maxlength="48" placeholder="Es. Locals del venerdì"></label>
        <label>Piazzamento<select data-deck-image-detail="place">${places.map(place => `<option value="${esc(place)}" ${details.place === place ? 'selected' : ''}>${place || 'Nessuno'}</option>`).join('')}</select></label>
        <label>Data<input type="date" data-deck-image-detail="date" value="${esc(details.date)}"></label>
      </div>
      <div class="deck-image-background ${details.background ? 'has-image' : ''}">
        <div class="deck-image-background-copy"><strong>Sfondo personalizzato</strong><small>${details.background ? esc(details.backgroundName || 'Immagine caricata') : 'Usa una tua foto come sfondo dell\u2019immagine. Resta sul tuo dispositivo.'}</small></div>
        <label class="btn secondary deck-image-background-pick">${details.background ? 'Cambia' : 'Carica sfondo'}<input type="file" accept="image/*" data-deck-image-background class="sr-only"></label>
        ${details.background ? '<button type="button" class="btn secondary" data-deck-image-background-clear>Rimuovi</button>' : ''}
        <label class="deck-image-logo-toggle"><input type="checkbox" data-deck-image-logo ${details.logo === false ? '' : 'checked'}><span class="deck-image-logo-thumb" aria-hidden="true"><img src="assets/fpt-logo.jpeg" alt=""></span><span><strong>Logo FPT</strong><small>In un cerchio, in basso a destra</small></span></label>
      </div>
      <div class="deck-image-actions">
        <button type="button" class="btn wide" data-deck-image-download ${this.imageExportBusy ? 'disabled' : ''}>Scarica PNG</button>
        <button type="button" class="btn secondary wide" data-deck-image-share ${this.imageExportBusy ? 'disabled' : ''}>${icon('share')} Condividi</button>
      </div>
    </aside></div>`;
  }
  openImageExport() {
    if (!this.active()) return;
    this.imageExportOpen = true; this.imageExportBusy = true; this.imageExportError = ''; this.imageExportCanvas = null;
    this.imageExportModel = null; this.imageExportLayout = null; this.imageExportRedraw = null;
    this.moreMenuOpen = false;
    this.onRender();
  }
  closeImageExport() { this.imageExportOpen = false; this.imageExportCanvas = null; this.imageExportModel = null; this.imageExportLayout = null; this.imageExportRedraw = null; this.onRender(); }
  setImageExportStyle(style) {
    if (style === this.imageExportStyle || this.imageExportBusy) return;
    this.imageExportStyle = style; this.imageExportBusy = true; this.imageExportError = '';
    this.onRender();
  }
  // Solo il canvas si ridisegna: un onRender() ricreerebbe il campo che si
  // sta scrivendo, facendo perdere il focus a ogni lettera.
  async setImageExportBackground(file) {
    if (!file) return;
    try {
      const background = await loadDeckImageBackground(file);
      this.imageExportDetails = { ...this.imageExportDetails, background, backgroundName: String(file.name || '').slice(0, 60) };
    } catch (error) { this.onToast?.(error?.message || 'Immagine non valida', 'err'); return; }
    this.refreshImageExportBackgroundRow();
  }
  clearImageExportBackground() {
    this.imageExportDetails = { ...this.imageExportDetails, background: null, backgroundName: '' };
    this.refreshImageExportBackgroundRow();
  }
  // Come per i campi di testo: si aggiorna solo la riga dello sfondo e si
  // ridisegna il canvas, senza un onRender() che lo ricreerebbe vuoto.
  refreshImageExportBackgroundRow() {
    this.imageExportRedraw?.(this.imageExportDetails);
    const row = document.querySelector('.deck-image-background');
    const deck = this.active();
    if (row && deck) {
      const holder = document.createElement('div');
      holder.innerHTML = this.imageExportView(deck);
      const next = holder.querySelector('.deck-image-background');
      if (next) { row.replaceWith(next); this.bindImageExportBackground(document); }
    }
  }
  bindImageExportBackground(root) {
    root.querySelectorAll('[data-deck-image-logo]').forEach(input => input.addEventListener('change', () => { this.imageExportDetails = { ...this.imageExportDetails, logo: input.checked }; this.drawImageExportPreview(); }));
    root.querySelectorAll('[data-deck-image-background]').forEach(input => input.addEventListener('change', () => { void this.setImageExportBackground(input.files?.[0]); input.value = ''; }));
    root.querySelectorAll('[data-deck-image-background-clear]').forEach(button => button.addEventListener('click', () => this.clearImageExportBackground()));
  }
  setImageExportDetail(key, value) {
    this.imageExportDetails = { ...this.imageExportDetails, [key]: value };
    this.imageExportRedraw?.(this.imageExportDetails);
  }
  // Disegna nel <canvas> già montato SENZA un secondo onRender() al
  // successo: onRender() sostituisce l'innerHTML e ricreerebbe il canvas,
  // cancellando i pixel appena disegnati. renderDeckImagePreview disegna il
  // primo frame (con placeholder per l'artwork non ancora in cache) in modo
  // SINCRONO prima ancora di tornare: la preview non aspetta mai il preload
  // completo. Il loading overlay e lo sblocco dei pulsanti Scarica/Condividi
  // vengono quindi applicati subito via DOM diretto (stesso principio di
  // refreshBoardSection() in js/market-watch.js: aggiornamento mirato, mai
  // un render pieno per un contenuto costoso da ricostruire) — il preload
  // prosegue in background e ridisegna via onProgress ad ogni artwork
  // risolto, incluse le risoluzioni tardive di richieste andate in timeout.
  // bind() richiama questo metodo ogni volta che il riferimento al canvas
  // cambia (riaperture/cambio modalità).
  drawImageExportPreview() {
    const deck = this.active(); if (!deck) return;
    const canvas = document.querySelector('[data-deck-image-canvas]'); if (!canvas) return;
    this.imageExportCanvas = canvas;
    const unlockControls = () => {
      const overlay = document.querySelector('[data-deck-image-loading]');
      if (overlay) overlay.hidden = true;
      document.querySelectorAll('[data-deck-image-download],[data-deck-image-share]').forEach(button => { button.disabled = false; });
    };
    try {
      const ownerName = member(deck.ownerSlug || this.state.currentUser)?.name || deck.ownerName || '';
      // Stesso ordine che si vede nel Deck Builder, sezione per sezione.
      const ordered = { ...deck, cards: sectionsFor(deck).flatMap(section => this.sortCards(deck.cards.filter(card => card.section === section))) };
      const { model, layout, ready, redraw } = renderDeckImagePreview(ordered, {
        style: this.imageExportStyle, details: this.imageExportDetails,
        ownerName, cardTypes:this.cardTypes, keepOrder: true, proxyUrl: '/api/card-image-proxy',
        cache: this.imageExportCache, canvas,
        onProgress: unlockControls
      });
      this.imageExportModel = model;
      this.imageExportLayout = layout;
      this.imageExportRedraw = redraw;
      ready.catch(() => {}); // ogni fallimento per-immagine è già un placeholder, mai un throw qui
    } catch (error) {
      this.imageExportError = error?.message || 'Generazione immagine non riuscita';
      this.onRender();
      return;
    } finally {
      this.imageExportBusy = false;
      unlockControls();
    }
  }
  async downloadImageExport() {
    try {
      await this.resolveCardTypes(this.active()); void this.resolveCardLevels(this.active());
      const canvas = document.querySelector('[data-deck-image-canvas]'); if (!canvas) return;
      const blob = await exportDeckImageBlob(canvas, { cache: this.imageExportCache, model: this.imageExportModel, layout: this.imageExportLayout, style: this.imageExportStyle, details: this.imageExportDetails });
      downloadDeckImageBlob(blob, this.active()?.name || 'mazzo');
    } catch (error) { this.onToast?.(error?.message || 'Download non riuscito'); }
  }
  async shareImageExport() {
    try {
      await this.resolveCardTypes(this.active()); void this.resolveCardLevels(this.active());
      const canvas = document.querySelector('[data-deck-image-canvas]'); if (!canvas) return;
      const blob = await exportDeckImageBlob(canvas, { cache: this.imageExportCache, model: this.imageExportModel, layout: this.imageExportLayout, style: this.imageExportStyle, details: this.imageExportDetails });
      const deckName = this.active()?.name || 'mazzo';
      if (canShareDeckImageBlob(blob, deckName)) await shareDeckImageBlob(blob, deckName, { title: deckName });
      else downloadDeckImageBlob(blob, deckName);
    } catch (error) { if (error?.name !== 'AbortError') this.onToast?.(error?.message || 'Condivisione non riuscita'); }
  }
  optcgImportView() {
    const result = this.optcgImportResult;
    return `<div class="detail-backdrop deck-dialog-backdrop" data-deck-optcg-import-close><aside class="card-detail deck-import" role="dialog" aria-modal="true"><button class="detail-close" data-deck-optcg-import-close aria-label="Chiudi">×</button><span class="eyebrow">OPTCGSim</span><h2>Importa da OPTCGSim</h2><p>Incolla la decklist copiata da OPTCGSim (una riga per carta, es. <code>4xOP17-086</code>).</p><label>Decklist<textarea data-deck-optcg-import-text rows="12" placeholder="1xOP13-004&#10;4xOP17-086&#10;3xOP01-016"></textarea></label><button class="btn wide" data-deck-optcg-import-run ${this.optcgImportBusy ? 'disabled' : ''}>${this.optcgImportBusy ? 'Importazione…' : 'Importa nel mazzo'}</button>${result ? `<div class="collection-save-status optcg-import-result"><strong>${result.resolved}/${result.total} carte riconosciute</strong>${result.unresolved.length ? `<p>Codici non riconosciuti: ${result.unresolved.map(code => esc(code)).join(', ')}</p>` : ''}${result.errors.length ? `<p>${result.errors.length} ${result.errors.length === 1 ? 'problema' : 'problemi'} di validazione: ${result.errors.map(esc).join(' · ')}</p>` : '<p>✓ Mazzo regolare</p>'}</div>` : ''}</aside></div>`;
  }
  missingOverlay(report, { readonly = false, ownerName = '' } = {}) {
    return `<div class="detail-backdrop deck-dialog-backdrop" data-deck-missing-close><aside class="card-detail deck-missing-panel" role="dialog" aria-modal="true" aria-label="Carte mancanti">
      <button class="detail-close" data-deck-missing-close aria-label="Chiudi">×</button>
      <span class="eyebrow">Disponibilità</span><h2>${report.percent}% pronto per il team</h2>
      ${readonly ? `<p class="deck-missing-readonly-note">Solo ${esc(ownerName || 'il proprietario')} può inviare una richiesta per queste carte.</p>` : ''}
      <div class="missing-card-list">${report.rows.length ? report.rows.map(row => missingRow(row, this.state.currentUser, { readonly, choice: this.missingRowChoices.get(row.catalogCardId) })).join('') : `<div class="deck-all-ready">✓ Tutte le carte sono disponibili ${readonly ? 'per il proprietario' : 'nella tua raccolta'}.</div>`}</div>
      ${!readonly && report.requestable ? `<button type="button" class="btn wide" data-deck-request-all ${this.busy || !this.isOnline() ? 'disabled' : ''}>${icon('swap')} Richiedi tutte le carte mancanti</button>` : ''}
    </aside></div>`;
  }
  importView() { return `<div class="detail-backdrop deck-dialog-backdrop" data-deck-import-close><aside class="card-detail deck-import" role="dialog" aria-modal="true"><button class="detail-close" data-deck-import-close aria-label="Chiudi">×</button><span class="eyebrow">Importazione</span><h2>Carica un mazzo</h2><p>Supporta file .ydk, passcode Yu-Gi-Oh! e liste del tipo “3 Nome carta”.</p><label>File YDK o testo<input type="file" data-deck-file accept=".ydk,.txt,text/plain"></label><label>Oppure incolla la lista<textarea data-deck-import-text rows="12" placeholder="#main&#10;46986414&#10;46986414&#10;#extra&#10;..."></textarea></label><button class="btn wide" data-deck-import-run ${this.busy ? 'disabled' : ''}>${this.busy ? 'Importazione…' : 'Importa nel mazzo'}</button></aside></div>`; }
  // Bloccati senza rivelare la condizione di sblocco (stesso principio già
  // usato per gli avatar di rivalità in js/cosmetics.js): solo un lucchetto
  // e un'etichetta oscurata, mai un hint sull'archetipo/streak richiesti.
  deckBoxTemplateOptionView(value, option, activeTemplate) {
    const unlocked = this.isDeckBoxUnlocked(value);
    return `<button data-deck-box-template="${value}" class="${activeTemplate === value ? 'active' : ''} ${unlocked ? '' : 'locked'}" ${unlocked ? '' : 'disabled aria-label="Deck Box bloccata"'}>${option.image ? `<img src="${esc(option.image)}" alt="${esc(unlocked ? option.label : 'Deck Box bloccata')}" loading="lazy">` : `<span>${icon('deck')}</span>`}${unlocked ? '' : `<i class="deck-box-lock">${icon('lock')}</i>`}<strong>${esc(unlocked ? option.label : '???')}</strong>${activeTemplate === value ? '<b>Selezionato</b>' : ''}</button>`;
  }
  coverPickerView(deck) { const cards = uniqueDeckCards(deck.cards), template = normalizeDeckBoxTemplate(deck.deckBoxTemplate); return `<div class="detail-backdrop deck-dialog-backdrop" data-deck-cover-close><aside class="card-detail deck-cover-picker" role="dialog" aria-modal="true" aria-labelledby="deck-cover-title"><button class="detail-close" data-deck-cover-close aria-label="Chiudi">×</button><span class="eyebrow">Deck Box Studio</span><h2 id="deck-cover-title">Personalizza la Deck Box</h2><p>Scegli modello, colore e carta firma. Anteprima immediata; modifiche conservate nella bozza del mazzo.</p><div class="deck-studio-layout"><div class="deck-studio-preview">${renderDeckBoxVisual(deck)}<strong>${esc(deck.name)}</strong><small>Anteprima in tempo reale</small></div><div class="deck-studio-controls"><label class="deck-studio-theme">Colore & cornice<select data-deck-theme>${deckThemeOptions(deck.deckTheme)}</select></label><h3>Modello Deck Box</h3><div class="deck-template-options">${Object.entries(DECK_BOX_TEMPLATES).map(([value, option]) => this.deckBoxTemplateOptionView(value, option, template)).join('')}</div></div><div class="deck-studio-signature"><div class="deck-signature-heading"><h3>Carta signature</h3><p>Usata dal modello dinamico. Deve essere già presente nel mazzo.</p></div>${cards.length ? `<div class="deck-cover-options">${cards.map(card => `<button data-deck-cover-card="${esc(card.catalogCardId)}" class="${String(deck.signatureCardId || '') === String(card.catalogCardId) ? 'active' : ''}">${card.imageUrl ? `<img src="${esc(card.imageUrl)}" alt="${esc(card.cardName)}" loading="lazy">` : icon('card')}<span><strong>${esc(card.cardName)}</strong><small>${labelsFor(deck)[card.section] || card.section}</small></span>${String(deck.signatureCardId || '') === String(card.catalogCardId) ? '<b>Signature</b>' : icon('arrow')}</button>`).join('')}</div>` : '<div class="deck-signature-empty">Aggiungi almeno una carta al mazzo per scegliere la signature.</div>'}</div></div><button class="btn wide deck-cover-back" data-deck-cover-close>Fatto · Torna al mazzo</button></aside></div>`; }
  printingPickerView() { const picker = this.printingPicker; return `<div class="detail-backdrop deck-dialog-backdrop" data-deck-printing-close><aside class="card-detail deck-printing-picker" role="dialog" aria-modal="true"><button class="detail-close" data-deck-printing-close aria-label="Chiudi">×</button><span class="eyebrow">Mazzo</span><h2>Seleziona la printing</h2><p>${esc(picker.cardName)} · nessuna scelta viene effettuata automaticamente.</p>${picker.loading ? '<div class="deck-printing-loading"><span class="loading-spinner"></span> Caricamento printing…</div>' : picker.error ? `<div class="connection-banner error">${esc(picker.error)}</div>` : picker.options.length ? `<div class="deck-printing-options">${picker.options.map(option => `<button data-deck-printing-option="${esc(option.printingId)}">${option.imageUrl ? `<img src="${esc(option.imageUrl)}" alt="">` : icon('card')}<span><strong>${esc(option.setCode || 'Set non indicato')}</strong><small>${esc(option.setName || 'Espansione non indicata')} · ${esc(option.rarity || 'Rarità non indicata')}</small></span>${icon('arrow')}</button>`).join('')}</div>` : '<div class="empty-state compact"><h3>Nessuna printing disponibile</h3><p>Aggiungi prima una copia precisa alla Raccolta.</p></div>'}</aside></div>`; }
  bind(root = document) {
    // L'attributo HTML autoplay funziona solo per video muti: per avere
    // l'audio il play() va chiamato da JS. Prova con audio, e solo se il
    // browser lo blocca (nessuna interazione recente) riprova muto così
    // almeno il video parte — non lasciarlo semplicemente fermo.
    root.querySelectorAll('[data-deck-celebrate]').forEach(video => {
      video.play().catch(() => { video.muted = true; video.play().catch(() => {}); });
      this.claimBattleReadyTitle();
    });
    root.querySelectorAll('[data-deck-new]').forEach(button => button.addEventListener('click', () => this.create()));
    root.querySelector('[data-deck-gallery]')?.addEventListener('click', () => this.showGallery());
    root.querySelectorAll('[data-deck-scope]').forEach(button => button.addEventListener('click', () => { this.scope = button.dataset.deckScope; if (this.scope === 'team' && !this.teamDecksAll.length && !this.teamLoadInFlight) void this.loadTeam().then(() => this.onRender()); this.onRender(); }));
    root.querySelectorAll('[data-deck-team-member]').forEach(button => button.addEventListener('click', () => { this.teamMemberFilter = button.dataset.deckTeamMember; this.onRender(); }));
    root.querySelectorAll('[data-deck-open-team]').forEach(button => button.addEventListener('click', () => this.openTeam(button.dataset.deckOpenTeam)));
    root.querySelector('[data-deck-save]')?.addEventListener('click', () => void this.save());
    this.bindHoldToDelete(root.querySelector('[data-deck-delete]'));
    root.querySelectorAll('[data-deck-theme-swatch]').forEach(button => button.addEventListener('click', () => { const deck = this.active(); if (!deck || deck.deckTheme === button.dataset.deckThemeSwatch) return; deck.deckTheme = button.dataset.deckThemeSwatch; this.markDirty(deck); this.onRender(); }));
    root.querySelector('[data-deck-stats-open]')?.addEventListener('click', () => { this.statsOpen = true; this.moreMenuOpen = false; this.statsScroll = 0; this.onRender(); });
    root.querySelectorAll('[data-deck-stats-close]').forEach(node => node.addEventListener('click', event => { if (event.target !== node && !event.target.closest('.detail-close')) return; this.statsOpen = false; this.onRender(); }));
    root.querySelectorAll('[data-deck-stats-hand]').forEach(button => button.addEventListener('click', () => { this.statsHandSize = Number(button.dataset.deckStatsHand) === 6 ? 6 : 5; this.keepStatsScroll(); this.onRender(); }));
    root.querySelectorAll('[data-deck-stat-role]').forEach(button => button.addEventListener('click', () => {
      const deck = this.active(); if (!deck) return;
      const roles = readDeckRoles(deck.id), id = button.dataset.deckStatRole, current = deckPool(deck.cards, roles).entries.find(entry => entry.id === id)?.role || '';
      roles[id] = current === button.dataset.role ? '' : button.dataset.role;
      writeDeckRoles(deck.id, roles); this.keepStatsScroll(); this.onRender();
    }));
    const statsSheet = root.querySelector('.deck-stats'); if (statsSheet && this.statsScroll) statsSheet.scrollTop = this.statsScroll;
    root.querySelector('[data-deck-name]')?.addEventListener('input', event => { const deck = this.active(); if (deck) { deck.name = event.target.value; this.markDirty(deck); } });
    root.querySelector('select[data-deck-theme]')?.addEventListener('change', event => { const deck = this.active(); if (!deck) return; deck.deckTheme = event.target.value; this.markDirty(deck); this.onRender(); });
    root.querySelector('[data-deck-cover-open]')?.addEventListener('click', () => { this.coverPickerOpen = true; this.moreMenuOpen = false; this.onRender(); });
    root.querySelector('[data-deck-image-open]')?.addEventListener('click', () => this.openImageExport());
    root.querySelectorAll('[data-deck-image-close]').forEach(node => node.addEventListener('click', event => { if (event.target !== node && !event.target.closest('.detail-close')) return; this.closeImageExport(); }));
    root.querySelectorAll('[data-deck-image-style]').forEach(button => button.addEventListener('click', () => this.setImageExportStyle(button.dataset.deckImageStyle)));
    this.bindImageExportBackground(root);
    root.querySelectorAll('[data-deck-image-detail]').forEach(field => field.addEventListener(field.tagName === 'SELECT' ? 'change' : 'input', () => this.setImageExportDetail(field.dataset.deckImageDetail, field.value)));
    root.querySelector('[data-deck-image-download]')?.addEventListener('click', () => void this.downloadImageExport());
    root.querySelector('[data-deck-image-share]')?.addEventListener('click', () => void this.shareImageExport());
    // Il canvas viene ricreato ad ogni onRender() (innerHTML replace): un
    // riferimento diverso da quello tracciato significa che va ridisegnato
    // (apertura, cambio Clean/Signature, o un render esterno non correlato
    // mentre la modale è aperta) — mai un rebuild dei dati del mazzo.
    if (this.imageExportOpen) {
      const canvas = root.querySelector('[data-deck-image-canvas]');
      if (canvas && canvas !== this.imageExportCanvas) this.drawImageExportPreview();
    }
    root.querySelectorAll('[data-deck-cover-close]').forEach(node => node.addEventListener('click', event => { if (event.target !== node && !event.target.closest('.detail-close')) return; event.preventDefault(); event.stopPropagation(); this.coverPickerOpen = false; this.onRender(); }));
    root.querySelectorAll('[data-deck-cover-card]').forEach(button => button.addEventListener('click', () => this.chooseCover(button.dataset.deckCoverCard)));
    root.querySelectorAll('[data-deck-box-template]').forEach(button => button.addEventListener('click', () => this.chooseDeckBoxTemplate(button.dataset.deckBoxTemplate)));
    root.querySelectorAll('[data-deck-open]').forEach(button => button.addEventListener('click', () => this.open(button.dataset.deckOpen)));
    const freshLayer = this.mountSearchLayer(root);
    if (freshLayer) {
      const layer = document.getElementById('deck-search-layer');
      const input = layer.querySelector('[data-deck-search]'), clear = layer.querySelector('[data-deck-search-clear]');
      input?.addEventListener('input', event => { if (clear) clear.hidden = !event.target.value; this.search(event.target.value); });
      clear?.addEventListener('click', event => { event.preventDefault(); if (!input) return; input.value = ''; clear.hidden = true; this.search(''); input.focus({ preventScroll:true }); });
      layer.querySelector('[data-deck-search-open]')?.addEventListener('click', () => this.openSearch());
      layer.querySelector('[data-deck-search-scrim]')?.addEventListener('click', event => { event.preventDefault(); layer.querySelector('[data-deck-search-close]')?.click(); });
      (document.getElementById('deck-search-layer') || root).querySelector('[data-deck-search-close]')?.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); if (!this.searchOpen) return; const ownsEntry = history.state?.deckSearch; this.closeSearch(); this.onRender(); if (ownsEntry) history.back(); });
      if (this.searchOpen) this.renderSearchResultsList();
    }
    // Il pannello resta in pagina tra un ridisegno e l'altro (aggiungere una
    // carta non lo ricrea più): qui si aggiornano solo stato e contatori.
    if (typeof document !== 'undefined' && document.getElementById('deck-search-layer')?.querySelector('[data-deck-search-sheet]')) { this.syncSearchSheet(); if (!freshLayer && this.searchOpen) this.refreshResultBadges(); }
    root.querySelectorAll('[data-deck-printing]').forEach(button => button.addEventListener('click', () => void this.openPrintingPicker(button.dataset.deckPrinting, button.dataset.deckPrintingSection)));
    root.querySelectorAll('[data-deck-printing-close]').forEach(node => node.addEventListener('click', event => { if (event.target !== node && !event.target.closest('.detail-close')) return; event.preventDefault(); event.stopPropagation(); this.printingPicker = null; this.onRender(); }));
    root.querySelectorAll('[data-deck-printing-option]').forEach(button => button.addEventListener('click', () => void this.choosePrinting(button.dataset.deckPrintingOption)));
    root.querySelectorAll('[data-deck-request]').forEach(button => button.addEventListener('click', () => void this.request(button.dataset.deckRequest)));
    root.querySelector('[data-deck-request-all]')?.addEventListener('click', () => void this.requestAll());
    root.querySelectorAll('[data-deck-owner]').forEach(select => select.addEventListener('change', () => this.setMissingRowChoice(select.dataset.deckOwner, { ownerSlug: select.value })));
    root.querySelectorAll('[data-deck-pre-agreed]').forEach(checkbox => checkbox.addEventListener('change', () => this.setMissingRowChoice(checkbox.dataset.deckPreAgreed, { preAgreed: checkbox.checked })));
    root.querySelectorAll('[data-deck-import]').forEach(button => button.addEventListener('click', () => { if (!this.active()) this.create(false); this.importOpen = true; this.moreMenuOpen = false; this.onRender(); }));
    root.querySelector('[data-deck-import-new]')?.addEventListener('click', () => { this.create(false); this.importOpen = true; this.onRender(); });
    root.querySelectorAll('[data-deck-import-close]').forEach(node => node.addEventListener('click', event => { if (event.target !== node && !event.target.closest('.detail-close')) return; event.preventDefault(); event.stopPropagation(); this.importOpen = false; this.onRender(); }));
    root.querySelector('[data-deck-file]')?.addEventListener('change', async event => { const text = await event.target.files?.[0]?.text(); const field = root.querySelector('[data-deck-import-text]'); if (field && text != null) field.value = text; });
    root.querySelector('[data-deck-import-run]')?.addEventListener('click', () => void this.importText(root.querySelector('[data-deck-import-text]')?.value || ''));
    root.querySelectorAll('[data-deck-optcg-import]').forEach(button => button.addEventListener('click', () => { if (!this.active()) this.create(false); this.optcgImportResult = null; this.optcgImportOpen = true; this.moreMenuOpen = false; this.onRender(); }));
    root.querySelector('[data-deck-optcg-import-new]')?.addEventListener('click', () => { this.create(false); this.optcgImportResult = null; this.optcgImportOpen = true; this.onRender(); });
    root.querySelectorAll('[data-deck-optcg-import-close]').forEach(node => node.addEventListener('click', event => { if (event.target !== node && !event.target.closest('.detail-close')) return; event.preventDefault(); event.stopPropagation(); this.optcgImportOpen = false; this.optcgImportResult = null; this.onRender(); }));
    root.querySelector('[data-deck-optcg-import-run]')?.addEventListener('click', () => void this.importOptcgList(root.querySelector('[data-deck-optcg-import-text]')?.value || ''));
    root.querySelectorAll('[data-deck-optcg-export]').forEach(button => button.addEventListener('click', () => { this.moreMenuOpen = false; this.onRender(); void this.copyOptcgExport(); }));
    root.querySelectorAll('[data-deck-section]').forEach(button => button.addEventListener('click', () => this.setSection(button.dataset.deckSection)));
    root.querySelector('[data-deck-pick-leader]')?.addEventListener('click', () => this.pickLeader());
    root.querySelectorAll('[data-deck-type-filter]').forEach(button => button.addEventListener('click', () => this.setTypeFilter(button.dataset.deckTypeFilter)));
    root.querySelector('[data-deck-sort-cycle]')?.addEventListener('click', () => this.cycleSort());
    root.querySelectorAll('[data-deck-card-select]').forEach(button => button.addEventListener('click', () => this.selectCard(button.dataset.deckCardSelect, button.dataset.deckCardSelectSection, button.dataset.deckCardSelectPrinting || null)));
    root.querySelector('[data-deck-sheet-close]')?.addEventListener('click', () => this.closeSheet());
    root.querySelectorAll('[data-deck-sheet-qty]').forEach(button => button.addEventListener('click', () => this.sheetQuantity(button.dataset.deckSheetQty === 'plus' ? 1 : -1)));
    root.querySelectorAll('[data-deck-sheet-move]').forEach(button => button.addEventListener('click', () => this.moveSelectedCard(button.dataset.deckSheetMove)));
    root.querySelector('[data-deck-sheet-remove]')?.addEventListener('click', () => this.removeSelectedCard());
    root.querySelectorAll('[data-deck-missing-open]').forEach(button => button.addEventListener('click', () => this.toggleMissingPanel(true)));
    root.querySelectorAll('[data-deck-missing-close]').forEach(node => node.addEventListener('click', event => { if (event.target !== node && !event.target.closest('.detail-close')) return; event.preventDefault(); event.stopPropagation(); this.toggleMissingPanel(false); }));
    root.querySelector('[data-deck-more]')?.addEventListener('click', () => this.toggleMoreMenu());
    root.querySelectorAll('[data-deck-more-close]').forEach(node => node.addEventListener('click', event => { if (event.target !== node && !event.target.closest('.detail-close')) return; event.preventDefault(); event.stopPropagation(); this.moreMenuOpen = false; this.onRender(); }));
    // Drag&drop solo nel proprio editor (mai sul mazzo di un compagno in
    // sola lettura) e solo quando l'ordinamento "Manuale" è attivo.
    if (this.screen === 'detail' && this.cardSort === 'manual') {
      root.querySelectorAll('.deck-mobile-grid .deck-tile').forEach(tile => tile.addEventListener('pointerdown', event => this.startTileDrag(event, tile)));
    }
  }
  // Tieni premuto (touch) o trascina subito (mouse) una tile in modalità
  // "Manuale" per riordinarla dentro la sua sezione. Il ritardo per il touch
  // esiste apposta per non rubare lo scroll verticale della griglia: se il
  // dito si muove prima che scatti, si interpreta come uno scroll e si
  // annulla tutto senza mai chiamare preventDefault.
  startTileDrag(event, tile) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const deck = this.active();
    if (!deck) return;
    const grid = tile.closest('.deck-mobile-grid');
    if (!grid) return;
    const catalogCardId = tile.dataset.deckCardSelect, section = tile.dataset.deckCardSelectSection, printingId = tile.dataset.deckCardSelectPrinting || null;
    const startX = event.clientX, startY = event.clientY, pointerId = event.pointerId;
    let armed = event.pointerType === 'mouse', moved = false, cancelled = false, lastTarget = null;
    const armTimer = event.pointerType === 'mouse' ? null : setTimeout(() => {
      if (cancelled) return;
      armed = true;
      try { tile.setPointerCapture(pointerId); } catch {}
      tile.classList.add('dragging');
      if (navigator.vibrate) { try { navigator.vibrate(12); } catch {} }
    }, 160);
    if (armed) { try { tile.setPointerCapture(pointerId); } catch {} tile.classList.add('dragging'); }
    const cleanup = () => {
      cancelled = true;
      if (armTimer) clearTimeout(armTimer);
      tile.removeEventListener('pointermove', onMove);
      tile.removeEventListener('pointerup', onUp);
      tile.removeEventListener('pointercancel', onCancel);
      tile.classList.remove('dragging');
      tile.style.transform = ''; tile.style.zIndex = ''; tile.style.pointerEvents = '';
      if (lastTarget) { lastTarget.classList.remove('drop-target'); lastTarget = null; }
    };
    const onMove = moveEvent => {
      if (moveEvent.pointerId !== pointerId) return;
      const dx = moveEvent.clientX - startX, dy = moveEvent.clientY - startY;
      if (!armed) { if (Math.hypot(dx, dy) > 8) cleanup(); return; }
      moved = true;
      moveEvent.preventDefault();
      tile.style.zIndex = '5';
      tile.style.transform = `translate(${dx}px, ${dy}px) scale(1.05)`;
      tile.style.pointerEvents = 'none';
      const hovered = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY)?.closest('.deck-tile');
      tile.style.pointerEvents = '';
      if (lastTarget && lastTarget !== hovered) lastTarget.classList.remove('drop-target');
      lastTarget = hovered && hovered !== tile && grid.contains(hovered) ? hovered : null;
      if (lastTarget) lastTarget.classList.add('drop-target');
    };
    const onUp = upEvent => {
      if (upEvent.pointerId !== pointerId) return;
      const shouldCommit = armed && moved && lastTarget;
      const target = lastTarget;
      cleanup();
      if (shouldCommit) this.reorderCard(deck, section, { catalogCardId, printingId }, { catalogCardId: target.dataset.deckCardSelect, printingId: target.dataset.deckCardSelectPrinting || null });
    };
    const onCancel = () => cleanup();
    tile.addEventListener('pointermove', onMove);
    tile.addEventListener('pointerup', onUp);
    tile.addEventListener('pointercancel', onCancel);
  }
  // Riordina `from` alla posizione di `to` dentro la stessa sezione: sposta
  // l'oggetto nella slice della sezione, poi lo reinserisce in deck.cards
  // sostituendo ogni occorrenza della sezione nell'ordine originale — così
  // l'interleaving con le altre sezioni resta intatto, cambia solo l'ordine
  // interno di questa.
  reorderCard(deck, section, from, to) {
    const items = deck.cards.filter(card => card.section === section);
    const fromIndex = items.findIndex(card => card.catalogCardId === from.catalogCardId && (card.printingId || null) === (from.printingId || null));
    const toIndex = items.findIndex(card => card.catalogCardId === to.catalogCardId && (card.printingId || null) === (to.printingId || null));
    if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return;
    const [moved] = items.splice(fromIndex, 1);
    items.splice(toIndex, 0, moved);
    let cursor = 0;
    deck.cards = deck.cards.map(card => card.section === section ? items[cursor++] : card);
    this.markDirty(deck);
    this.onRender();
  }
  open(id) { if (!this.decks.some(deck => deck.id === id)) return; this.activeId = id; this.previewId = id; this.screen = 'detail'; this.resetEditorView(); void this.resolveCardTypes(this.active()); void this.resolveCardLevels(this.active()); void this.resolveCardCosts(this.active()); this.onRender(); }
  openTeam(id) { if (!this.teamDecks.some(deck => deck.id === id)) return; this.teamDetailId = id; this.screen = 'team-detail'; this.resetEditorView(); void this.resolveCardTypes(this.activeTeamDeck()); void this.resolveCardLevels(this.activeTeamDeck()); void this.resolveCardCosts(this.activeTeamDeck()); this.onRender(); }
  showGallery(render = true) { this.screen = 'gallery'; this.teamDetailId = ''; this.importOpen = false; this.coverPickerOpen = false; this.printingPicker = null; if (render) this.onRender(); }
  create(render = true) { const deck = { id: `draft-${Date.now()}`, persisted: false, dirty: true, ownerSlug: this.state.currentUser, name: 'Nuovo mazzo', format: 'TCG Avanzato', game: this.state.game, cards: [], cover: '', signatureCardId: null, deckTheme: DEFAULT_DECK_THEME, deckBoxTemplate: DEFAULT_DECK_BOX_TEMPLATE }; this.state.decks = [deck, ...(this.state.decks || [])]; this.activeId = deck.id; this.previewId = deck.id; this.screen = 'detail'; this.resetEditorView(); this.persistDrafts(); if (render) this.onRender(); }
  // Riparte sempre dalla prima sezione dell'adapter per Yu-Gi-Oh (Main). Per
  // One Piece il Leader ha ora la sua card dedicata (P1.0) fuori dai tab, così
  // la ricerca generica targetizza subito il Main invece del Leader.
  // L'ordinamento resta quello scelto dall'utente quando si riapre un mazzo
  // dello STESSO gioco (persiste apposta, non va azzerato ogni volta) — ma
  // se non è un'opzione valida per questo gioco (es. si arriva da un mazzo
  // Yu-Gi-Oh con "Tipo" e si apre un mazzo One Piece) si torna al default di
  // quel gioco, che per One Piece è "Costo" crescente su richiesta esplicita
  // dell'utente (non va scelto a mano ogni volta).
  resetEditorView() {
    const deck = this.screen === 'team-detail' ? this.activeTeamDeck() : this.active(), first = deck?.game === 'onepiece' ? 'main' : (sectionsFor(deck)[0] || 'main');
    this.activeSection = first; this.targetSection = first; this.cardTypeFilter = 'all'; this.selectedCard = null; this.missingPanelOpen = false; this.moreMenuOpen = false; this.catalogExpansion = 'all'; this.catalogColors = new Set(); this.catalogColorsTouched = false;
    const sortOptions = sortOptionsFor(deck?.game);
    // Ogni mazzo si apre SEMPRE nell'ordinamento di default del gioco: Costo
    // per One Piece, Tipo (mostri dal livello più alto) per Yu-Gi-Oh. Prima
    // l'ultimo ordinamento scelto restava su tutti i mazzi (es. "Manuale"
    // usato una volta per trascinare una carta), e le carte non erano ordinate.
    this.cardSort = sortOptions[0].value;
  }
  setSection(section) { const deck = this.screen === 'team-detail' ? this.activeTeamDeck() : this.active(); if (!sectionsFor(deck).includes(section)) return; this.activeSection = section; this.targetSection = section; this.selectedCard = null; this.onRender(); }
  // Apre la ricerca generica targetizzata sul Leader (bottone "Scegli"/"Cambia"
  // della hero, P1.0) — stessa apertura che fa `search()` digitando, così il
  // tasto indietro/la X la chiudono allo stesso modo.
  pickLeader() {
    const deck = this.active(); if (!deck) return;
    this.targetSection = 'leader';
    if (!this.searchOpen) { this.searchOpen = true; history.pushState({ deckSearch:true }, '', location.href); }
    this.onRender();
    this.openSearch();
  }
  setTypeFilter(value) { if (!TYPE_FILTERS.some(f => f.value === value)) return; this.cardTypeFilter = value; this.onRender(); }
  selectCard(catalogCardId, section, printingId = null) { const deck = this.screen === 'team-detail' ? this.activeTeamDeck() : this.active(); if (!deck?.cards.some(item => item.catalogCardId === catalogCardId && item.section === section && (item.printingId || null) === (printingId || null))) return; this.selectedCard = { catalogCardId, section, printingId: printingId || null }; this.missingPanelOpen = false; this.onRender(); }
  closeSheet() { this.selectedCard = null; this.onRender(); }
  sheetQuantity(delta) { const sel = this.selectedCard; if (!sel) return; this.quantity(sel.catalogCardId, sel.section, delta, sel.printingId); if (!this.active()?.cards.some(card => card.catalogCardId === sel.catalogCardId && card.section === sel.section && (card.printingId || null) === (sel.printingId || null))) this.selectedCard = null; this.onRender(); }
  moveSelectedCard(toSection) {
    const deck = this.active(), sel = this.selectedCard;
    if (!deck || !sel || !sectionsFor(deck).includes(toSection) || toSection === sel.section) return;
    const item = deck.cards.find(card => card.catalogCardId === sel.catalogCardId && card.section === sel.section && (card.printingId || null) === (sel.printingId || null));
    if (!item) return;
    if (deck.game === 'onepiece' && toSection === 'leader') deck.cards = deck.cards.filter(card => card === item || card.section !== 'leader');
    const destination = deck.cards.find(card => card.catalogCardId === sel.catalogCardId && card.section === toSection && (card.printingId || null) === (sel.printingId || null));
    const budget = copyBudget(deck, toSection, sel.catalogCardId, destination);
    if (destination) { destination.quantity = Math.min(budget, destination.quantity + item.quantity); deck.cards = deck.cards.filter(card => card !== item); }
    else { item.section = toSection; item.quantity = Math.min(budget, item.quantity); }
    this.selectedCard = { catalogCardId: sel.catalogCardId, section: toSection, printingId: sel.printingId };
    this.activeSection = toSection;
    this.markDirty(deck); this.onRender();
  }
  removeSelectedCard() {
    const deck = this.active(), sel = this.selectedCard;
    if (!deck || !sel) return;
    deck.cards = deck.cards.filter(card => !(card.catalogCardId === sel.catalogCardId && card.section === sel.section && (card.printingId || null) === (sel.printingId || null)));
    if (String(deck.signatureCardId || '') === String(sel.catalogCardId) && !deck.cards.some(card => String(card.catalogCardId) === String(sel.catalogCardId))) deck.signatureCardId = null;
    // Leader rimosso: il prefiltro Colore (P1.0.1) torna "automatico" così si
    // riallinea subito al prossimo Leader scelto, invece di restare bloccato
    // sui colori di quello appena tolto.
    if (deck.game === 'onepiece' && sel.section === 'leader') { this.catalogColors = new Set(); this.catalogColorsTouched = false; }
    this.selectedCard = null;
    this.markDirty(deck); this.onRender();
  }
  toggleMissingPanel(open) { this.missingPanelOpen = open; if (open) this.selectedCard = null; else this.missingRowChoices.clear(); this.onRender(); }
  toggleMoreMenu() { this.moreMenuOpen = !this.moreMenuOpen; this.onRender(); }
  setSort(value) { const deck = this.screen === 'team-detail' ? this.activeTeamDeck() : this.active(); if (!sortOptionsFor(deck?.game).some(option => option.value === value)) return; this.cardSort = value; this.onRender(); }
  cycleSort() { const deck = this.screen === 'team-detail' ? this.activeTeamDeck() : this.active(); const options = sortOptionsFor(deck?.game); const index = options.findIndex(option => option.value === this.cardSort); this.setSort(options[(index + 1) % options.length].value); }
  // Livelli dei mostri per l'ordinamento "Tipo": cache separata dai tipi
  // (quella dei tipi è già popolata per i mazzi esistenti e non ha i livelli).
  async resolveCardLevels(deck) {
    if (!deck || deck.game !== 'yugioh' || !this.cardLevelsByIds) return;
    if (this.levelsRequest) return this.levelsRequest;
    const ids = [...new Set(deck.cards.map(card => card.catalogCardId))].filter(id => !(id in this.cardLevels) || !(id in this.cardFrames));
    if (!ids.length) return;
    this.levelsRequest = (async () => {
      try {
        // Il tipo completo (es. "XYZ Monster") serve a ordinare l'Extra Deck;
        // arriva dalla stessa cache di cardTypesByIds, senza richieste in più.
        const [resolved, frames] = await Promise.all([this.cardLevelsByIds(ids, deck.game), this.cardTypesByIds ? this.cardTypesByIds(ids, deck.game).catch(() => ({})) : {}]);
        for (const id of ids) { if (Object.hasOwn(resolved, id)) this.cardLevels[id] = resolved[id]; this.cardFrames[id] = frames[id] || ''; }
      } catch {} finally { this.levelsRequest = null; this.onRender(); }
    })();
    return this.levelsRequest;
  }
  async resolveCardTypes(deck) {
    if (!deck || deck.game !== 'yugioh' || !this.cardTypesByIds) return;
    if (this.cardTypesRequest) return this.cardTypesRequest;
    const ids = [...new Set(deck.cards.map(card => card.catalogCardId))].filter(id => !(id in this.cardTypes));
    if (!ids.length) return;
    this.typesLoading = true;
    this.cardTypesRequest = (async () => {
    try {
      const resolved = await this.cardTypesByIds(ids, deck.game);
      for (const id of ids) this.cardTypes[id] = coarseCardType(resolved[id] || '');
      writeTypeCache(this.cardTypes);
    } finally {
      this.typesLoading = false;
      this.cardTypesRequest = null;
      this.onRender();
    }
    })();
    return this.cardTypesRequest;
  }
  // Costo One Piece per l'ordinamento "Costo" (default del Main): stesso
  // ruolo di resolveCardTypes, ma la fonte è l'adapter di gioco
  // (card_printings) invece di YGOPRODeck, e non c'è nulla da fare per
  // Yu-Gi-Oh (l'adapter non espone cardCostsByIds).
  async resolveCardCosts(deck) {
    const adapter = getGameAdapter(deck?.game);
    if (!deck || !adapter.cardCostsByIds || this.costsLoading) return;
    const ids = [...new Set(deck.cards.map(card => card.catalogCardId))].filter(id => !(id in this.cardCosts));
    if (!ids.length) return;
    this.costsLoading = true;
    try {
      const resolved = await adapter.cardCostsByIds(ids);
      // Solo gli id che il catalogo ha davvero risposto: se la chiamata fallisce
      // non si memorizza "nessun costo", così alla prossima apertura si riprova.
      for (const id of ids) if (Object.hasOwn(resolved, id)) this.cardCosts[id] = resolved[id];
      Object.assign(this.cardKinds, adapter.cachedCardKinds?.(ids) || {});
    } finally {
      this.costsLoading = false;
      this.onRender();
    }
  }
  search(query) {
    const revision = ++this.searchRevision;
    const game = this.state.game;
    this.searchQuery = query;
    if (query.trim().length >= 3 && !this.searchOpen) {
      this.searchOpen = true;
      history.pushState({ deckSearch:true }, '', location.href);
      // Niente full render qui (romperebbe il focus mentre si digita): il
      // pannello si apre a mano sull'elemento già in pagina.
      this.syncSearchSheet();
    }
    clearTimeout(this.searchTimer);
    const box = document.querySelector('[data-deck-search-results]');
    if (!box) return;
    if (query.trim().length < 3) { this.searchResults = []; document.querySelector('[data-deck-catalog-filters]')?.replaceChildren(); this.renderSearchResultsList(); return; }
    box.innerHTML = '<p class="deck-search-hint"><span class="loading-spinner"></span> Ricerca…</p>';
    this.searchTimer = setTimeout(async () => {
      const results = await this.searchCards(query, game);
      // The response can arrive after a newer search, a close, or a game switch.
      if (revision !== this.searchRevision || game !== this.state.game) return;
      this.searchResults = results;
      if (game === 'onepiece' && this.catalogExpansion !== 'all'
          && !results.some(card => card.setCode === this.catalogExpansion)) {
        this.catalogExpansion = 'all';
      }
      this.renderSearchResultsList();
    }, 260);
  }
  // Filtri catalogo One Piece (P1.0.1): applicati lato client sui risultati
  // già scaricati da questa ricerca, mai una nuova chiamata di rete. Il
  // filtro Colore vale solo quando si cerca per il Main (targetSection) — non
  // ha senso filtrare la scelta del Leader sui colori del Leader stesso.
  activeCatalogColors(deck) {
    if (this.targetSection !== 'main') return new Set();
    if (this.catalogColorsTouched) return this.catalogColors;
    const leaderColors = deck?.cards.find(item => item.section === 'leader')?.colors;
    return new Set(onePieceColorList(leaderColors));
  }
  filteredCatalogResults() {
    const deck = this.active();
    if (!deck || deck.game !== 'onepiece') return this.searchResults;
    let list = this.searchResults;
    if (this.catalogExpansion !== 'all') list = list.filter(card => (card.setCode || '') === this.catalogExpansion);
    const colors = this.activeCatalogColors(deck);
    if (colors.size) list = list.filter(card => { const cardColors = onePieceColorList(card.colors); return !cardColors.length || cardColors.some(color => colors.has(color)); });
    return list;
  }
  // Espansione + Colore vivono nella stessa zona imperativa dei risultati
  // (data-deck-catalog-filters), mai nel template dichiarativo: un onRender()
  // pieno qui romperebbe il focus dell'input mentre si digita, esattamente
  // come per data-deck-search-results.
  catalogFiltersView(deck) {
    const codes = [...new Set(this.searchResults.map(card => card.setCode || '').filter(Boolean))].sort((a, b) => a.localeCompare(b, 'it'));
    const expansionRow = codes.length ? `<div class="deck-mh-filters" role="group" aria-label="Filtra per espansione"><div class="deck-mh-chip-scroll"><button type="button" class="chip ${this.catalogExpansion === 'all' ? 'active' : ''}" data-deck-catalog-expansion="all">Tutte</button>${codes.map(code => `<button type="button" class="chip ${this.catalogExpansion === code ? 'active' : ''}" data-deck-catalog-expansion="${esc(code)}">${esc(code)}</button>`).join('')}</div></div>` : '';
    if (this.targetSection !== 'main') return expansionRow;
    const active = this.activeCatalogColors(deck);
    const colorRow = `<div class="deck-mh-filters" role="group" aria-label="Filtra per colore"><div class="deck-mh-chip-scroll">${ONE_PIECE_COLORS.map(color => `<button type="button" class="chip ${active.has(color) ? 'active' : ''}" data-deck-catalog-color="${esc(color)}"><i class="leader-color-dot ${esc(color.toLowerCase())}"></i>${esc(colorLabel(color))}</button>`).join('')}</div>${this.catalogColorsTouched && active.size ? `<button type="button" class="clear-filters" data-deck-catalog-color-reset>Mostra tutti</button>` : ''}</div>`;
    const leader = deck.cards.find(item => item.section === 'leader');
    const note = !this.catalogColorsTouched && active.size ? `<div class="data-note catalog-prefilter-note">${icon('info')}<span>Prefiltrato sui colori del Leader (${esc(leader?.cardName || '')}). <button type="button" class="clear-filters" data-deck-catalog-color-reset>Mostra tutti i colori</button></span></div>` : '';
    return `${expansionRow}${colorRow}${note}`;
  }
  toggleCatalogColor(color) {
    if (!this.catalogColorsTouched) { this.catalogColors = new Set(this.activeCatalogColors(this.active())); this.catalogColorsTouched = true; }
    if (this.catalogColors.has(color)) this.catalogColors.delete(color); else this.catalogColors.add(color);
  }
  bindCatalogFilters(root) {
    root.querySelectorAll('[data-deck-catalog-expansion]').forEach(button => button.addEventListener('click', () => { this.catalogExpansion = button.dataset.deckCatalogExpansion; this.renderSearchResultsList(); }));
    root.querySelectorAll('[data-deck-catalog-color]').forEach(button => button.addEventListener('click', () => { this.toggleCatalogColor(button.dataset.deckCatalogColor); this.renderSearchResultsList(); }));
    root.querySelector('[data-deck-catalog-color-reset]')?.addEventListener('click', () => { this.catalogColorsTouched = true; this.catalogColors = new Set(); this.renderSearchResultsList(); });
  }
  // Ricerca a pannello (2026-11-10, approvata in artifact): sale dal basso sul
  // telefono, colonna a destra su PC. Il mazzo resta visibile sopra.
  searchSheet(deck) {
    const isOnePiece = deck.game === 'onepiece';
    return `<button type="button" class="deck-search-fab deck-search-tab ${this.searchOpen ? 'hidden' : ''}" data-deck-search-open aria-label="Cerca carte">${icon('search')}<span>Cerca</span></button>
      <button type="button" class="deck-search-scrim ${this.searchOpen ? 'on' : ''}" data-deck-search-scrim aria-label="Chiudi ricerca" tabindex="-1"></button>
      <section class="deck-search-sheet ${this.searchOpen ? 'open' : ''} ${this.searchExpanded ? 'full' : ''}" data-deck-search-sheet aria-label="Cerca carte">
        <i class="deck-search-fx" aria-hidden="true"></i>
        <div class="deck-search-head"><strong>// Cerca carte</strong></div>
        <div class="deck-search-row"><label class="deck-search-box">${icon('search')}<input data-deck-search autocomplete="off" enterkeyhint="search" placeholder="Cerca una carta…" value="${esc(this.searchQuery || '')}" aria-label="Nome della carta"><button type="button" class="deck-search-clear-text" data-deck-search-clear aria-label="Cancella il testo" ${this.searchQuery ? '' : 'hidden'}>×</button></label><button type="button" class="deck-search-close" data-deck-search-close aria-label="Chiudi ricerca">›</button></div>
        <p class="deck-search-target" data-deck-search-target>${esc(this.searchTargetText(deck))}</p>
        ${isOnePiece ? '<div data-deck-catalog-filters></div>' : '<div class="deck-mh-chip-scroll deck-result-filters" data-deck-result-filters></div>'}
        <div data-deck-search-results class="deck-search-results"></div>
        <div class="deck-result-peek" data-deck-result-peek-box hidden></div>
      </section>`;
  }
  // Linguetta, fascia scura e pannello vivono in un livello figlio di <body>:
  // dentro .page-stage (view-transition-name = contesto di sovrapposizione)
  // la barra in alto e la navigazione finivano sopra al pannello e
  // coprivano il campo di ricerca. Il livello si vede solo nella pagina Mazzi.
  mountSearchLayer(root) {
    if (typeof document === 'undefined' || !document.body) return;
    let layer = document.getElementById('deck-search-layer');
    const fresh = [...(root.querySelectorAll?.('.deck-mobile [data-deck-search-open], .deck-mobile [data-deck-search-scrim], .deck-mobile [data-deck-search-sheet]') || [])];
    const deck = this.active(), key = deck ? `${deck.id}:${deck.game}` : '';
    if (fresh.length) {
      if (!layer) { layer = document.createElement('div'); layer.id = 'deck-search-layer'; document.body.append(layer); }
      if (this.searchLayerKey === key && layer.querySelector('[data-deck-search-sheet]')) { fresh.forEach(node => node.remove()); return false; }
      layer.replaceChildren(...fresh); this.searchLayerKey = key; return true;
    }
    if (layer && !document.querySelector('.deck-mobile')) { layer.replaceChildren(); this.searchLayerKey = ''; }
    return false;
  }
  // Dopo un'aggiunta: aggiorna sul posto copie, destinazione e "pieno" di ogni
  // risultato, senza ricreare le immagini (niente sfarfallio, scroll intatto).
  refreshResultBadges() {
    const deck = this.active(), list = this.visibleResults || []; if (!deck) return;
    const labels = labelsFor(deck);
    document.querySelectorAll('[data-deck-result-card]').forEach(tile => {
      const card = list[Number(tile.dataset.deckResultCard)]; if (!card) return;
      const owned = this.resultOwned(deck, card), destination = this.resultDestination(deck, card), name = (labels[destination] || destination).replace(' Deck', '');
      tile.classList.toggle('is-full', owned.full); tile.dataset.dest = destination;
      const badge = tile.querySelector('.deck-result-owned'); if (badge) badge.textContent = `${owned.used}/${owned.cap}`;
      const dest = tile.querySelector('.deck-result-dest'); if (dest) dest.textContent = name.toUpperCase();
      const add = tile.querySelector('[data-deck-result]');
      if (add) { if (owned.full) add.setAttribute('aria-disabled', 'true'); else add.removeAttribute('aria-disabled'); add.setAttribute('aria-label', `Aggiungi ${card.name} al ${name}`); }
    });
  }
  searchTargetText(deck) {
    if (deck.game === 'onepiece') return this.targetSection === 'leader' ? 'Le carte toccate diventano il tuo Leader' : 'Le carte vanno nel Main Deck';
    return this.activeSection === 'side' ? 'Le carte vanno nel Side Deck' : 'Main o Extra in automatico · per il Side apri la scheda Side';
  }
  // Dove finisce una carta della ricerca: Yu-Gi-Oh! decide da solo Main/Extra
  // dal tipo (Fusione, Synchro, Xyz, Link -> Extra) e usa il Side solo se è
  // la scheda aperta; One Piece usa la sezione puntata (Leader o Main).
  resultDestination(deck, card) {
    if (deck.game !== 'yugioh') return this.targetSection;
    if (this.activeSection === 'side') return 'side';
    return isExtraDeckCard(card) ? 'extra' : 'main';
  }
  resultOwned(deck, card) {
    const id = canonicalCatalogCardId(card.id, deck.game) || String(card.id);
    const destination = this.resultDestination(deck, card);
    const cap = copyCap(deck, destination);
    const used = deck.cards.filter(item => item.catalogCardId === id && (deck.game === 'yugioh' || item.section === destination)).reduce((sum, item) => sum + Number(item.quantity || 0), 0);
    return { used, cap, full: used >= cap };
  }
  visibleSearchResults(deck) {
    const list = this.filteredCatalogResults();
    if (deck.game !== 'yugioh' || this.resultFilter === 'all') return list;
    return list.filter(card => this.resultFilter === 'extra' ? isExtraDeckCard(card) : !isExtraDeckCard(card) && coarseCardType(card.type || '') === this.resultFilter);
  }
  openSearch() {
    if (!this.searchOpen) { this.searchOpen = true; history.pushState({ deckSearch:true }, '', location.href); }
    this.syncSearchSheet();
    this.renderSearchResultsList();
    setTimeout(() => document.querySelector('[data-deck-search]')?.focus({ preventScroll:true }), 60);
  }
  // Aggiorna solo classi e testo del pannello già in pagina: un onRender()
  // farebbe perdere il focus all'input mentre si scrive.
  syncSearchSheet() {
    const deck = this.active();
    document.querySelector('[data-deck-search-sheet]')?.classList.toggle('open', this.searchOpen);
    document.querySelector('[data-deck-search-sheet]')?.classList.toggle('full', this.searchExpanded);
    document.querySelector('[data-deck-search-open]')?.classList.toggle('hidden', this.searchOpen);
    document.querySelector('[data-deck-search-scrim]')?.classList.toggle('on', this.searchOpen);
    const target = document.querySelector('[data-deck-search-target]'); if (target && deck) target.textContent = this.searchTargetText(deck);
    document.querySelector('.deck-mobile')?.classList.toggle('search-open', this.searchOpen);
  }
  resultFiltersView(deck, list) {
    if (deck.game !== 'yugioh') return '';
    const options = [['all', 'Tutte'], ['monster', 'Mostri'], ['spell', 'Magie'], ['trap', 'Trappole'], ['extra', 'Extra']];
    return options.map(([value, text]) => `<button type="button" class="chip ${this.resultFilter === value ? 'active' : ''}" data-deck-result-filter="${value}">${text}</button>`).join('') + `<span class="chip deck-result-count">${list.length} risultati</span>`;
  }
  renderResultPeek(deck, card) {
    const box = document.querySelector('[data-deck-result-peek-box]'); if (!box) return;
    if (!card) { box.hidden = true; box.innerHTML = ''; return; }
    const owned = this.resultOwned(deck, card), destination = this.resultDestination(deck, card), labels = labelsFor(deck);
    const yugioh = deck.game === 'yugioh', autoSection = yugioh ? (isExtraDeckCard(card) ? 'extra' : 'main') : this.targetSection;
    box.innerHTML = `<div class="deck-result-peek-card" role="dialog" aria-label="${esc(card.name)}"><img src="${esc(card.fullImage || card.image || '')}" alt=""><strong>${esc(card.name)}</strong><small>${esc(card.type || 'Carta')} · ${owned.used}/${owned.cap} nel mazzo</small><div class="deck-result-peek-actions"><button type="button" class="btn" data-deck-peek-add="${autoSection}" ${owned.full && destination !== 'side' ? 'disabled' : ''}>+ ${esc((labels[autoSection] || autoSection).replace(' Deck', ''))}</button>${yugioh ? `<button type="button" class="btn secondary" data-deck-peek-add="side" ${owned.full ? 'disabled' : ''}>+ Side</button>` : ''}<button type="button" class="btn secondary deck-result-peek-close" data-deck-peek-close>Chiudi</button></div></div>`;
    box.hidden = false;
    box.querySelectorAll('[data-deck-peek-add]').forEach(button => button.addEventListener('click', () => { this.resultPeek = -1; box.hidden = true; this.add(card, button.dataset.deckPeekAdd); }));
    box.querySelector('[data-deck-peek-close]')?.addEventListener('click', () => { this.resultPeek = -1; this.renderResultPeek(deck, null); });
  }
  renderSearchResultsList() {
    const deck = this.active();
    const filtersBox = document.querySelector('[data-deck-catalog-filters]');
    if (filtersBox && deck?.game === 'onepiece') { filtersBox.innerHTML = this.catalogFiltersView(deck); this.bindCatalogFilters(filtersBox); }
    const current = document.querySelector('[data-deck-search-results]');
    if (!current) return;
    const list = this.visibleSearchResults(deck);
    this.visibleResults = list;
    const filters = document.querySelector('[data-deck-result-filters]');
    if (filters && deck) { filters.innerHTML = this.resultFiltersView(deck, list); filters.querySelectorAll('[data-deck-result-filter]').forEach(button => button.addEventListener('click', () => { this.resultFilter = button.dataset.deckResultFilter; this.renderSearchResultsList(); })); }
    const labels = deck ? labelsFor(deck) : {};
    const query = String(this.searchQuery || '').trim();
    current.innerHTML = list.map((card, index) => {
      const owned = this.resultOwned(deck, card), destination = this.resultDestination(deck, card);
      const name = (labels[destination] || destination).replace(' Deck', '');
      return `<div class="deck-result ${owned.full ? 'is-full' : ''}" data-deck-result-card="${index}" data-dest="${esc(destination)}"><button type="button" class="deck-result-art" data-deck-result-peek="${index}" aria-label="Vedi ${esc(card.name)}">${card.image ? `<img src="${esc(card.image)}" alt="" loading="lazy" draggable="false">` : `<span>${esc(card.name)}</span>`}</button><span class="deck-result-dest">${esc(name.toUpperCase())}</span><span class="deck-result-owned">${owned.used}/${owned.cap}</span><button type="button" class="deck-result-add" data-deck-result="${index}" ${owned.full ? 'aria-disabled="true"' : ''} aria-label="Aggiungi ${esc(card.name)} al ${esc(name)}">+<span class="sr-only">${esc(card.name)}</span></button></div>`;
    }).join('') + (list.length ? '<p class="deck-search-hint">Tocca + per aggiungere · tieni premuta una carta e trascinala nel mazzo · tocca l’immagine per vederla</p>' : `<p class="deck-search-hint">${query.length < 3 ? 'Scrivi il nome di una carta per iniziare.' : this.searchResults.length ? 'Nessuna carta con questi filtri.' : 'Nessuna carta trovata. Prova con una parola sola del nome.'}</p>`);
    current.querySelectorAll('[data-deck-result]').forEach(button => button.addEventListener('click', () => { const card = list[Number(button.dataset.deckResult)]; if (button.getAttribute('aria-disabled') === 'true') { this.onToast?.(`Hai già il massimo di copie di ${card.name}`); return; } this.add(card); }));
    current.querySelectorAll('[data-deck-result-peek]').forEach(button => button.addEventListener('click', event => { if (this.resultDrag?.justDropped) { event.preventDefault(); return; } this.resultPeek = Number(button.dataset.deckResultPeek); this.renderResultPeek(deck, list[this.resultPeek]); }));
    if (this.resultsScroll) { current.scrollTop = this.resultsScroll; this.resultsScroll = 0; }
  }
  closeSearch() {
    if (typeof document !== 'undefined') {
      const layer = document.getElementById('deck-search-layer');
      const input = layer?.querySelector('[data-deck-search]'); if (input) input.value = '';
      const clear = layer?.querySelector('[data-deck-search-clear]'); if (clear) clear.hidden = true;
      const results = layer?.querySelector('[data-deck-search-results]'); if (results) results.innerHTML = '';
      layer?.querySelector('[data-deck-catalog-filters]')?.replaceChildren();
      const peek = layer?.querySelector('[data-deck-result-peek-box]'); if (peek) { peek.hidden = true; peek.innerHTML = ''; }
    }
    this.closeSearchState();
  }
  closeSearchState() { ++this.searchRevision; this.searchOpen = false; this.searchExpanded = false; this.resultPeek = -1; this.resultsScroll = 0; this.searchQuery = ''; this.searchResults = []; this.catalogExpansion = 'all'; this.catalogColorsTouched = false; this.catalogColors = new Set(); clearTimeout(this.searchTimer); }
  add(card, section = this.targetSection, quantity = 1) {
    const deck = this.active(); if (!deck || !card) return;
    // Yu-Gi-Oh!: Main ed Extra si decidono dal tipo, anche con la scheda Extra
    // aperta (prima una Magia finiva nell'Extra); il Side resta una scelta esplicita.
    const destination = deck.game === 'yugioh' && (section === 'main' || section === 'extra') ? (isExtraDeckCard(card) ? 'extra' : 'main') : section, id = canonicalCatalogCardId(card.id, deck.game) || String(card.id);
    // One Piece: il Leader è uno slot unico (sostituisce, non si accumula).
    // Una volta scelto, la ricerca torna a targetizzare il Main di default
    // (P1.0 — "Cambia" sulla hero è l'unico modo per riaprirla sul Leader).
    if (deck.game === 'onepiece' && destination === 'leader') { deck.cards = deck.cards.filter(item => item.section !== 'leader'); this.targetSection = 'main'; this.catalogColors = new Set(); this.catalogColorsTouched = false; }
    const colors = Array.isArray(card.colors) && card.colors.length ? card.colors : undefined;
    // La ricerca/aggiunta rapida non chiede quale printing fisica scegliere:
    // finisce sempre nella riga "non risolta" (printingId assente) per
    // questa carta logica — altre printing specifiche (Fase 4.1) restano
    // righe separate e non vengono toccate qui.
    const existing = deck.cards.find(item => item.catalogCardId === id && item.section === destination && !item.printingId);
    const budget = copyBudget(deck, destination, id, existing);
    if (budget <= (existing?.quantity || 0)) { this.onToast?.(`Hai già il massimo di copie di ${card.name}`); return; }
    if (existing) { existing.quantity = Math.min(budget, existing.quantity + quantity); existing.banTcg = card.banTcg || existing.banTcg || ''; if (colors) existing.colors = colors; }
    else deck.cards.push({ catalogCardId: id, cardName: card.name, imageUrl: card.fullImage || card.image || '', banTcg: card.banTcg || '', section: destination, quantity: Math.min(budget, quantity), ...(colors ? { colors } : {}) });
    deck.cover = deck.cover || card.fullImage || card.image || '';
    this.rememberCardType(id, card.type);
    if (deck.game === 'onepiece' && card.type && !(id in this.cardKinds)) this.cardKinds[id] = card.type;
    this.rememberCardLevel(id, card.level, deck);
    this.rememberCardCost(id, card.cost);
    this.markDirty(deck);
    const doc = typeof document === 'undefined' ? null : document;
    const typing = doc?.activeElement?.matches?.('[data-deck-search]');
    this.resultsScroll = doc?.querySelector('[data-deck-search-results]')?.scrollTop || 0;
    this.lastAddedKey = `${id}:${destination}`;
    this.onRender();
    this.onToast?.(`+1 ${card.name} → ${(labelsFor(deck)[destination] || destination).replace(' Deck', '')}`);
    try { navigator.vibrate?.(15); } catch {}
    // La ricerca resta aperta: bind() rimette query e risultati (con lo stesso
    // scroll). Il focus torna all'input solo se si stava scrivendo, così sul
    // telefono la tastiera non si riapre a ogni carta aggiunta.
    if (this.searchOpen && destination === 'leader') this.renderSearchResultsList();
    if (this.searchOpen && typing) {
      const input = document.querySelector('[data-deck-search]');
      if (input) { input.focus({ preventScroll:true }); const pos = input.value.length; input.setSelectionRange(pos, pos); }
    }
  }
  // Tieni premuta una carta dei risultati (~0,45 s) e trascinala sul mazzo:
  // uno scorrimento veloce resta uno scroll della lista. Touch e mouse.
  installResultDrag() {
    const point = event => event.touches?.[0] || event.changedTouches?.[0] || event;
    const overDeck = (x, y) => {
      const sheet = document.querySelector('[data-deck-search-sheet]')?.getBoundingClientRect();
      const area = document.querySelector('.deck-mobile')?.getBoundingClientRect();
      if (!area || x < area.left || x > area.right || y < 0) return false;
      if (sheet && x >= sheet.left && x <= sheet.right && y >= sheet.top && y <= sheet.bottom) return false;
      return true;
    };
    const stop = () => {
      const drag = this.resultDrag; if (!drag) return;
      clearTimeout(drag.timer); drag.tile?.classList.remove('is-pressing'); drag.ghost?.remove();
      document.querySelector('.deck-mobile')?.classList.remove('deck-drop-active', 'deck-drop-over');
      document.querySelector('[data-deck-search-sheet]')?.classList.remove('is-dragging');
      document.querySelector('[data-deck-search-scrim]')?.classList.remove('is-dragging');
      this.resultDrag = drag.dropped ? { justDropped:true } : null;
      if (drag.dropped) setTimeout(() => { if (this.resultDrag?.justDropped) this.resultDrag = null; }, 400);
    };
    const start = (event) => {
      const tile = event.target.closest?.('[data-deck-result-card]');
      if (!tile || event.target.closest('[data-deck-result]') || tile.classList.contains('is-full') || (event.button !== undefined && event.button !== 0 && !event.touches)) return;
      const { clientX:x, clientY:y } = point(event);
      const card = this.visibleResults?.[Number(tile.dataset.deckResultCard)]; if (!card) return;
      this.resultDrag = { tile, card, x, y, dragging:false, timer:setTimeout(() => begin(), 450) };
      tile.classList.add('is-pressing');
    };
    const begin = () => {
      const drag = this.resultDrag; if (!drag || drag.dragging) return;
      drag.dragging = true; drag.tile.classList.remove('is-pressing');
      const deck = this.active(), destination = deck ? this.resultDestination(deck, drag.card) : 'main';
      const ghost = document.createElement('div'); ghost.className = 'deck-drag-ghost';
      ghost.innerHTML = `${drag.card.image ? `<img src="${esc(drag.card.image)}" alt="">` : ''}<span>→ ${esc((labelsFor(deck)[destination] || destination).replace(' Deck', '').toUpperCase())}</span>`;
      document.body.append(ghost); drag.ghost = ghost; move(drag.x, drag.y);
      document.querySelector('.deck-mobile')?.classList.add('deck-drop-active');
      document.querySelector('[data-deck-search-sheet]')?.classList.add('is-dragging');
      document.querySelector('[data-deck-search-scrim]')?.classList.add('is-dragging');
      try { navigator.vibrate?.(25); } catch {}
    };
    const move = (x, y) => {
      const drag = this.resultDrag; if (!drag?.ghost) return;
      drag.ghost.style.left = `${x}px`; drag.ghost.style.top = `${y}px`;
      document.querySelector('.deck-mobile')?.classList.toggle('deck-drop-over', overDeck(x, y));
    };
    const track = (event) => {
      const drag = this.resultDrag; if (!drag || drag.justDropped) return;
      const { clientX:x, clientY:y } = point(event);
      if (drag.dragging) { if (event.cancelable) event.preventDefault(); move(x, y); return; }
      if (Math.hypot(x - drag.x, y - drag.y) > 10) stop(); else { drag.x = x; drag.y = y; }
    };
    const end = (event) => {
      const drag = this.resultDrag; if (!drag || drag.justDropped) return;
      if (drag.dragging) {
        const { clientX:x, clientY:y } = point(event);
        drag.dropped = true;
        const inside = overDeck(x, y), card = drag.card;
        stop();
        if (inside) this.add(card); else this.onToast?.('Rilascia la carta sopra il mazzo');
        return;
      }
      stop();
    };
    document.addEventListener('touchstart', start, { passive:true });
    document.addEventListener('touchmove', track, { passive:false });
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', stop);
    document.addEventListener('mousedown', start);
    document.addEventListener('mousemove', track);
    document.addEventListener('mouseup', end);
    document.addEventListener('contextmenu', event => { if (event.target.closest?.('[data-deck-result-card]')) event.preventDefault(); });
  }
  rememberCardLevel(id, level, deck) {
    if (deck?.game !== 'yugioh' || id in this.cardLevels) return;
    if (typeof level === 'number' && Number.isFinite(level)) { this.cardLevels[id] = level; return; }
    if (level === null) { this.cardLevels[id] = null; return; }
    queueMicrotask(() => void this.resolveCardLevels(deck));
  }
  rememberCardType(id, rawType) { if (!rawType) return; if (!this.cardFrames[id]) this.cardFrames[id] = String(rawType); const bucket = coarseCardType(rawType); if (this.cardTypes[id] === bucket) return; this.cardTypes[id] = bucket; writeTypeCache(this.cardTypes); }
  // Il risultato di ricerca One Piece porta già il costo (catalog.js): non
  // serve aspettare resolveCardCosts (pensato per backfillare le carte di
  // un mazzo già salvato, che non lo portano con sé) per una carta appena
  // aggiunta in questa sessione.
  rememberCardCost(id, cost) {
    if (id in this.cardCosts) return;
    const value = cost === null || cost === undefined || cost === '' ? NaN : Number(cost);
    if (Number.isFinite(value)) { this.cardCosts[id] = value; return; }
    // Costo assente nel risultato di ricerca: lo chiede al catalogo invece di
    // mandare la carta in fondo alla lista per sempre.
    const deck = this.screen === 'team-detail' ? this.activeTeamDeck() : this.active();
    if (deck?.game === 'onepiece') queueMicrotask(() => void this.resolveCardCosts(deck));
  }
  quantity(id, section, delta, printingId = null) { const deck = this.active(), item = deck?.cards.find(card => card.catalogCardId === id && card.section === section && (card.printingId || null) === (printingId || null)); if (!item) return; item.quantity = Math.min(copyBudget(deck, section, id, item), item.quantity + delta); if (item.quantity <= 0) { deck.cards = deck.cards.filter(card => card !== item); if (String(deck.signatureCardId || '') === String(id) && !deck.cards.some(card => String(card.catalogCardId) === String(id))) deck.signatureCardId = null; } this.markDirty(deck); this.onRender(); }
  chooseCover(catalogCardId) { const deck = this.active(); if (!deck?.cards.some(card => String(card.catalogCardId) === String(catalogCardId))) return this.onToast('La cover deve appartenere al mazzo'); deck.signatureCardId = String(catalogCardId); this.markDirty(deck); this.onToast('Carta signature aggiornata'); this.onRender(); }
  // I 4 modelli storici (procedural/arcane-vault/infernal-dragon/cyber-core)
  // restano sempre disponibili (nessuna regressione) — solo i modelli
  // "archetipo" (js/cosmetics.js, deckbox_<key>) richiedono lo sblocco.
  // getCosmetics è opzionale (undefined durante il boot prima che
  // StatsController abbia caricato i cosmetic): finché non è disponibile, i
  // modelli sbloccabili restano bloccati per sicurezza, mai aperti per default.
  isDeckBoxUnlocked(templateKey) {
    if (!Object.hasOwn(DECK_BOX_TEMPLATES, templateKey)) return false;
    if (!ARCHETYPE_DECK_BOX_KEYS.has(templateKey)) return true;
    const unlocked = this.getCosmetics?.()?.unlocked;
    return Boolean(unlocked?.includes(`deckbox_${templateKey}`));
  }
  chooseDeckBoxTemplate(value) { const deck = this.active(), template = normalizeDeckBoxTemplate(value), preset = DECK_BOX_TEMPLATES[template]; if (!deck || !this.isDeckBoxUnlocked(template)) return; deck.deckBoxTemplate = template; if (preset.theme) deck.deckTheme = preset.theme; this.markDirty(deck); this.onToast(`Deck Box: ${preset.label}`); this.onRender(); }
  async openPrintingPicker(catalogCardId, section) { const deck = this.active(), card = deck?.cards.find(item => item.catalogCardId === catalogCardId && item.section === section); if (!deck?.persisted) return this.onToast('Salva il mazzo prima di selezionare la printing'); this.printingPicker = { catalogCardId, section, cardName: card?.cardName || 'Carta', loading: true, error: '', options: [] }; this.onRender(); try { const rows = await this.api.deckPrintingOptions(deck.id, catalogCardId); if (!this.printingPicker) return; this.printingPicker.options = (rows || []).map(row => ({ printingId: row.printing_id || row.printingId, setCode: row.set_code || row.setCode || '', setName: row.set_name || row.setName || '', rarity: row.rarity || '', imageUrl: row.image_url || row.imageUrl || '' })); } catch (error) { if (this.printingPicker) this.printingPicker.error = error.message || 'Printing non disponibili'; } finally { if (this.printingPicker) this.printingPicker.loading = false; this.onRender(); } }
  async choosePrinting(printingId) { const picker = this.printingPicker, deck = this.active(); if (!picker || !deck) return; const option = picker.options.find(item => item.printingId === printingId); this.busy = true; try { await this.api.setDeckCardPrinting(deck.id, picker.catalogCardId, picker.section, printingId); const card = deck.cards.find(item => item.catalogCardId === picker.catalogCardId && item.section === picker.section); if (card) { card.printingId = printingId; card.printingSetCode = option?.setCode || ''; card.printingRarity = option?.rarity || ''; if (option?.imageUrl) card.imageUrl = option.imageUrl; } this.printingPicker = null; this.onToast('Printing collegata al mazzo'); } catch (error) { this.onToast(error.message || 'Selezione non riuscita'); } finally { this.busy = false; this.onRender(); } }
  async save() { const deck = this.active(); if (!deck || !deck.name.trim() || !this.isOnline()) return this.onToast('Nome del mazzo o connessione non disponibili', 'err'); if (!deck.cards.length) return this.onToast('Aggiungi almeno una carta prima di salvare il mazzo', 'warn'); for (const card of deck.cards) card.catalogCardId = canonicalCatalogCardId(card.catalogCardId, deck.game) || card.catalogCardId; const oldId = deck.id; this.busy = true; this.onRender(); try { const result = await this.api.saveDeck(deck), id = String(result?.id || result || oldId); this.clearDraft(oldId); if (result?.deckBoxPersisted === false) { deck.id = id; deck.persisted = true; deck.dirty = true; this.persistDrafts(); await this.load(); this.onToast('Mazzo salvato · Deck Box locale fino alla migration'); } else { await this.load(); this.onToast('Mazzo salvato'); } this.activeId = id; this.previewId = id; } catch (error) { this.onToast(error.message || 'Salvataggio non riuscito', 'err'); } finally { this.busy = false; this.onRender(); } }
  // Il ricalcolo ricrea il pannello: si conserva la posizione nell'elenco.
  keepStatsScroll() { this.statsScroll = (typeof document !== 'undefined' && document.querySelector('.deck-stats')?.scrollTop) || 0; }
  // Elimina mazzo: con dito o mouse si tiene premuto 1 s (niente tocchi per
  // errore); da tastiera resta la conferma classica.
  bindHoldToDelete(button) {
    if (!button || button.disabled) return;
    // Il dito viene "catturato" dal tasto: un piccolo scivolamento non annulla
    // più la pressione. Se il telefono interrompe comunque il gesto (menu
    // contestuale, lente iOS), resta il doppio tocco: il primo arma, il secondo
    // entro 3 s elimina.
    let timer = 0, done = false, armedUntil = 0, armTimer = 0;
    const label = button.querySelector('small'), idle = label?.textContent || '';
    const stop = () => { clearTimeout(timer); timer = 0; button.classList.remove('holding'); };
    const disarm = () => { clearTimeout(armTimer); armedUntil = 0; button.classList.remove('armed'); if (label) label.textContent = idle; };
    const fire = () => { done = true; stop(); disarm(); void this.remove({ confirmed:true }); };
    button.addEventListener('pointerdown', event => { if (event.button > 0) return; done = false; try { button.setPointerCapture(event.pointerId); } catch {} button.classList.add('holding'); timer = setTimeout(fire, 1000); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, stop);
    button.addEventListener('contextmenu', event => event.preventDefault());
    button.addEventListener('click', event => {
      if (done) return;
      if (event.detail === 0) return void this.remove();
      if (armedUntil > Date.now()) return fire();
      armedUntil = Date.now() + 3000; button.classList.add('armed'); if (label) label.textContent = 'tocca di nuovo per eliminare';
      armTimer = setTimeout(disarm, 3000);
    });
  }
  async remove({ confirmed = false } = {}) { const deck = this.active(); if (!deck?.persisted || (!confirmed && !(await fptConfirm('Il mazzo sparisce da tutti i dispositivi. I match giocati restano nelle statistiche.', { title:`Eliminare “${deck.name}”?`, confirmLabel:'Elimina' })))) return; this.moreMenuOpen = false; this.busy = true; try { await this.api.deleteDeck(deck.id); this.clearDraft(deck.id); await this.load(); this.activeId = this.decks[0]?.id || ''; this.previewId = this.activeId; this.screen = 'gallery'; this.onToast('Mazzo eliminato'); } catch (error) { this.onToast(error.message || 'Eliminazione non riuscita'); } finally { this.busy = false; this.onRender(); } }
  async importText(text) { if (!text.trim()) return this.onToast('Incolla una lista o seleziona un file'); this.busy = true; this.onRender(); try { const parsed = parseDeckList(text), resolved = new Map(); for (const item of parsed) { const key = item.id ? `id:${item.id}` : `name:${item.name.toLowerCase()}`; if (resolved.has(key)) continue; const card = item.id ? await this.findCardById(item.id, '', this.state.game) : await this.findCard(item.name, this.state.game); if (card) resolved.set(key, card); } for (const item of parsed) { const card = resolved.get(item.id ? `id:${item.id}` : `name:${item.name.toLowerCase()}`); if (card) this.addSilent(card, item.section, item.quantity); } if (!resolved.size) throw new Error('Nessuna carta valida trovata nella lista'); this.importOpen = false; this.onToast(`${resolved.size} carte importate`); } catch (error) { this.onToast(error.message || 'Importazione non riuscita'); } finally { this.busy = false; this.onRender(); } }
  addSilent(card, section, quantity) { const deck = this.active(), id = canonicalCatalogCardId(card.id, deck.game) || String(card.id); if (deck.game === 'onepiece' && section === 'leader') deck.cards = deck.cards.filter(item => item.section !== 'leader'); const colors = Array.isArray(card.colors) && card.colors.length ? card.colors : undefined, existing = deck.cards.find(item => item.catalogCardId === id && item.section === section && !item.printingId), budget = copyBudget(deck, section, id, existing); if (existing) { existing.quantity = Math.min(budget, existing.quantity + quantity); existing.banTcg = card.banTcg || existing.banTcg || ''; if (colors) existing.colors = colors; } else deck.cards.push({ catalogCardId: id, cardName: card.name, imageUrl: card.fullImage || card.image || '', banTcg: card.banTcg || '', section, quantity: Math.min(budget, quantity), ...(colors ? { colors } : {}) }); deck.cover = deck.cover || card.fullImage || card.image || ''; this.rememberCardType(id, card.type); this.rememberCardCost(id, card.cost); this.markDirty(deck); }
  // Import OPTCGSim (P1.1): formato "4xOP17-086", una carta logica per riga —
  // niente printing fisica assunta (resta printingId null, la Fase 4.1 la
  // aggancerà eventualmente dalla Raccolta). Leader/Main si distinguono dal
  // `type` risolto dal catalogo, non da un marcatore nella lista: OPTCGSim
  // non ne usa uno. Le righe DON!! (se presenti) sono ignorate: il DON!! è
  // già auto-riempito alla creazione del mazzo (P1.0).
  async importOptcgList(text) {
    const deck = this.active();
    if (!deck || deck.game !== 'onepiece') return;
    const adapter = getGameAdapter('onepiece');
    const parsed = adapter.parseOptcgList(text);
    if (!parsed.length) return this.onToast('Incolla una decklist OPTCGSim valida');
    this.optcgImportBusy = true; this.onRender();
    const unresolved = [];
    let resolved = 0;
    try {
      for (const { code, quantity } of parsed) {
        const card = await adapter.findCardById(code);
        if (!card) { unresolved.push(code); continue; }
        if (adapter.isDonCard(card)) continue;
        this.addSilent(card, adapter.isLeaderCard(card) ? 'leader' : 'main', quantity);
        resolved++;
      }
      const { errors } = adapter.validateDeck(deck);
      this.optcgImportResult = { total: parsed.length, resolved, unresolved, errors };
    } finally {
      this.optcgImportBusy = false;
      this.onRender();
    }
  }
  // Export FPT -> OPTCGSim (P1.1): aggrega tutte le printing (regular,
  // parallel, ecc.) della stessa carta logica in una sola riga, perché
  // OPTCGSim vuole l'identità della carta, non l'inventario fisico di FPT.
  // Non blocca la copia se il mazzo non è regolare: avvisa e lascia scegliere.
  async copyOptcgExport() {
    const deck = this.active();
    if (!deck || deck.game !== 'onepiece') return;
    const adapter = getGameAdapter('onepiece');
    const { valid, errors } = adapter.validateDeck(deck);
    if (!valid && !(await fptConfirm(`Mazzo non conforme:\n${errors.join('\n')}\n\nCopiare comunque?`, { title:'Mazzo non conforme', confirmLabel:'Copia comunque', danger:false }))) return;
    const leader = deck.cards.find(item => item.section === 'leader');
    const mainByCard = new Map();
    for (const card of deck.cards) {
      if (card.section !== 'main') continue;
      const entry = mainByCard.get(card.catalogCardId) || { catalogCardId: card.catalogCardId, quantity: 0 };
      entry.quantity += Number(card.quantity || 0);
      mainByCard.set(card.catalogCardId, entry);
    }
    const lines = [];
    if (leader) lines.push(`1x${leader.catalogCardId}`);
    for (const entry of mainByCard.values()) lines.push(`${entry.quantity}x${entry.catalogCardId}`);
    if (!lines.length) return this.onToast('Il mazzo è vuoto, niente da copiare');
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      this.onToast('Lista copiata per OPTCGSim');
    } catch {
      this.onToast('Copia non riuscita: il browser ha negato l\'accesso agli appunti');
    }
  }
  markDirty(deck) { deck.dirty = true; deck.ownerSlug = this.state.currentUser; this.persistDrafts(); }
  // Stesso bug di js/core.js saveState(): una quota locale già esaurita non
  // deve mai interrompere a metà il chiamante (qui, il salvataggio di un
  // mazzo) — la bozza locale è un acceleratore per la ripresa offline, mai
  // una condizione per completare un salvataggio già confermato dal server.
  persistDrafts() { const current = readDrafts().filter(deck => deck.ownerSlug !== this.state.currentUser), dirty = (this.state.decks || []).filter(deck => deck.ownerSlug === this.state.currentUser && (deck.dirty || !deck.persisted)); try { localStorage.setItem(DRAFTS_KEY, JSON.stringify([...current, ...dirty])); } catch (error) { console.warn('persistDrafts: scrittura locale non riuscita (quota storage?)', error); } }
  clearDraft(id) { const next = readDrafts().filter(deck => !(deck.ownerSlug === this.state.currentUser && deck.id === id)); try { localStorage.setItem(DRAFTS_KEY, JSON.stringify(next)); } catch (error) { console.warn('clearDraft: scrittura locale non riuscita (quota storage?)', error); } }
  setMissingRowChoice(cardId, patch) { if (!cardId) return; this.missingRowChoices.set(cardId, { ...this.missingRowChoices.get(cardId), ...patch }); }
  async request(cardId) {
    const row = deckAvailability(this.active(), this.state.collection, this.state.currentUser, { loans:this.state.loans }).rows.find(item => item.catalogCardId === cardId);
    const choice = this.missingRowChoices.get(cardId);
    const owner = (row?.owners || []).find(candidate => candidate.ownerSlug === choice?.ownerSlug) || row?.best;
    if (!row || !owner) return;
    const preAgreed = Boolean(choice?.preAgreed);
    this.busy = true; this.onRender();
    try {
      let remaining = row.missing;
      const note = preAgreed ? `Prestito già concordato per il mazzo ${this.active().name}` : `Richiesta automatica dal mazzo ${this.active().name}`;
      for (const item of owner.items) {
        const quantity = Math.min(remaining, item.quantityAvailable);
        if (quantity > 0) await this.api.requestCollectionLoan(item.id, quantity, note, preAgreed, crypto.randomUUID());
        remaining -= quantity; if (!remaining) break;
      }
      await this.onLoansChanged?.();
      this.onToast(preAgreed ? `${owner.ownerName} deve solo confermare: prestito segnato come già concordato` : `Richiesta inviata a ${owner.ownerName}`);
    } catch (error) { this.onToast(error.message || 'Richiesta non riuscita'); } finally { this.busy = false; this.onRender(); }
  }
  async requestAll() { const rows = deckAvailability(this.active(), this.state.collection, this.state.currentUser, { loans:this.state.loans }).rows.filter(row => row.best); for (const row of rows) await this.request(row.catalogCardId); }
}

export function deckAvailability(deck, collection, currentUser, { ownerSlug = '', loans = [] } = {}) {
  // ownerSlug lets a viewer browse a teammate's deck read-only: "owned" is computed
  // from that owner's own collection rows instead of the viewer's, and the
  // teammate suggestions exclude the owner instead of the current viewer.
  const reference = ownerSlug || currentUser;
  const cards = deck?.cards || [], team = collection?.team || [], mine = ownerSlug ? team.filter(item => item.ownerSlug === reference) : (collection?.mine || []), required = new Map();
  for (const card of cards) { const key = deckCardIdentityKey(card), entry = required.get(key) || { ...card, quantity: 0 }; entry.quantity += Number(card.quantity || 0); required.set(key, entry); }
  let total = 0, covered = 0, requestable = 0; const rows = [], perCard = new Map();
  for (const card of required.values()) {
    const ownedMine = mine.filter(item => sameDeckCardIdentity(card, item)).reduce((sum, item) => sum + Number(item.quantityAvailable || 0), 0);
    const borrowed = borrowedForCard(card, loans, reference, deck?.game || card.game || 'yugioh');
    const owned = ownedMine + borrowed.quantity;
    const owners = new Map();
    for (const item of team) {
      if (item.ownerSlug === reference || Number(item.quantityAvailable || 0) <= 0 || !sameDeckCardIdentity(card, item)) continue;
      const entry = owners.get(item.ownerSlug) || { ownerSlug: item.ownerSlug, ownerName: item.ownerName, quantity: 0, items: [] };
      entry.quantity += Number(item.quantityAvailable || 0); entry.items.push(item); owners.set(item.ownerSlug, entry);
    }
    const missing = Math.max(0, card.quantity - owned), sortedOwners = [...owners.values()].sort((a, b) => b.quantity - a.quantity), best = sortedOwners[0] || null;
    total += card.quantity; covered += Math.min(card.quantity, owned);
    const entry = { ...card, owned, ownedMine, borrowed: borrowed.quantity, borrowedFrom: borrowed.sources, missing, best, owners: sortedOwners };
    perCard.set(deckCardIdentityKey(card), entry);
    if (missing) { if (best) requestable += 1; rows.push(entry); }
  }
  return { total, covered, percent: total ? Math.round(covered / total * 100) : 0, rows, requestable, perCard };
}
function borrowedForCard(card, loans, reference, game) {
  const bySource = new Map();
  for (const loan of loans || []) {
    if (loan.game !== game || loan.status !== 'active' || loan.borrower !== reference) continue;
    if (!sameDeckCardIdentity(card, { catalogCardId: loan.externalId, cardName: loan.cardName, game: loan.game })) continue;
    const remaining = Math.max(0, (loan.acceptedQuantity || loan.quantity || 0) - (loan.returnedQuantity || 0));
    if (!remaining) continue;
    const source = bySource.get(loan.owner) || { ownerSlug: loan.owner, ownerName: member(loan.owner)?.name || loan.owner, quantity: 0 };
    source.quantity += remaining;
    bySource.set(loan.owner, source);
  }
  const sources = [...bySource.values()];
  return { quantity: sources.reduce((sum, source) => sum + source.quantity, 0), sources };
}


export function sameDeckCardIdentity(card, item) {
  const game = card?.game || item?.game || 'yugioh';
  const cardHasId = validCatalogCardId(card?.catalogCardId, game), itemHasId = validCatalogCardId(item?.catalogCardId, game);
  if (cardHasId && itemHasId) return canonicalCatalogCardId(card.catalogCardId, game) === canonicalCatalogCardId(item.catalogCardId, game);
  const cardName = normalizeDeckCardName(card?.cardName), itemName = normalizeDeckCardName(item?.cardName);
  return Boolean(cardName && itemName) && cardName === itemName;
}
export function parseDeckList(text) { let section = 'main'; const merged = new Map(); for (const raw of String(text).split(/\r?\n/)) { const line = raw.trim(); if (!line) continue; const marker = line.toLowerCase(); if (marker === '#main' || marker === 'main deck' || marker === 'main:') { section = 'main'; continue; } if (marker === '#extra' || marker === 'extra deck' || marker === 'extra:') { section = 'extra'; continue; } if (marker === '!side' || marker === '#side' || marker === 'side deck' || marker === 'side:') { section = 'side'; continue; } if (line.startsWith('#') || line.startsWith('!')) continue; const match = line.match(/^(?:(\d{1,2})\s*[x×]?\s+)?(.+)$/), quantity = Math.max(1, Number(match?.[1] || 1)), value = (match?.[2] || line).trim(), id = /^\d{5,10}$/.test(value) ? value : ''; const key = `${section}:${id || value.toLowerCase()}`, existing = merged.get(key); if (existing) existing.quantity += quantity; else merged.set(key, { section, quantity, id, name: id ? '' : value }); } return [...merged.values()]; }
function mapDeck(row) { return stripOnePieceDon({ id: String(row.id), persisted: true, dirty: false, ownerSlug: row.owner_slug || row.ownerSlug || '', name: row.name, format: row.format || 'TCG Avanzato', game: row.game, signatureCardId: row.signature_card_id || row.signatureCardId || null, deckTheme: row.deck_theme || row.deckTheme || DEFAULT_DECK_THEME, deckBoxTemplate: row.deck_box_template || row.deckBoxTemplate || DEFAULT_DECK_BOX_TEMPLATE, createdAt: row.created_at || row.createdAt || '', updatedAt: row.updated_at || row.updatedAt || '', cards: (row.cards || []).map(card => ({ catalogCardId: String(card.catalog_card_id || card.catalogCardId), cardName: card.card_name || card.cardName, imageUrl: card.image_url || card.imageUrl || '', croppedImageUrl: card.cropped_image_url || card.croppedImageUrl || '', banTcg: card.ban_tcg || card.banTcg || '', section: card.section || 'main', quantity: Number(card.quantity || 1), printingId: card.printing_id || card.printingId || null, printingSetCode: card.printing_set_code || card.printingSetCode || '', printingRarity: card.printing_rarity || card.printingRarity || '' })), cover: row.cover_image_url || row.coverImageUrl || '' }); }
// I DON!! non fanno parte della lista One Piece (vedi rules.js): le righe
// della vecchia sezione 'don' si scartano da mazzi salvati e bozze.
function stripOnePieceDon(deck) { if (deck?.game === 'onepiece' && Array.isArray(deck.cards)) deck.cards = deck.cards.filter(card => card.section !== 'don'); return deck; }
function mapTeamDeck(row) { return { ...mapDeck(row), ownerName: row.owner_name || row.ownerName || 'Membro del team' }; }
function uniqueDeckCards(cards = []) { const seen = new Set(); return cards.filter(card => { const key = String(card.catalogCardId); if (seen.has(key)) return false; seen.add(key); return true; }); }
function readDrafts() { try { const value = JSON.parse(localStorage.getItem(DRAFTS_KEY) || '[]'); return Array.isArray(value) ? value.map(stripOnePieceDon) : []; } catch { return []; } }
// Le tessere della griglia sono piccole: per Yu-Gi-Oh! basta la versione
// "cards_small" di YGOPRODeck (~28 KB invece di ~176 KB), nitida anche su schermi
// 2x a questa dimensione. Con 40+ carte era la causa del ritardo all'apertura
// del mazzo su rete mobile. La scheda della carta continua a usare l'immagine grande.
export function deckTileImage(url) {
  return String(url || '').replace(/^(https:\/\/images\.ygoprodeck\.com\/images\/)cards\/(\d+\.jpg)(?=$|[?#])/i, '$1cards_small/$2');
}
export function isExtraDeckCard(card) { return /fusion|synchro|xyz|link/i.test(String(card?.type || '')); }
function sectionTotal(deck, section) { return deck.cards.filter(card => card.section === section).reduce((sum, card) => sum + card.quantity, 0); }
// Limite copie per singolo catalogCardId in una sezione: 1 per il Leader
// (slot unico), 4 per il Main One Piece, 99 (invariato) per tutto il resto.
function copyCap(deck, section) {
  if (deck?.game === 'onepiece') { if (section === 'leader') return 1; if (section === 'main') return 4; }
  if (deck?.game === 'yugioh') return 3;
  return 99;
}
// Quanto puoi ancora aggiungere a `excludeItem` (riga esistente, o null per
// una riga nuova) prima di superare copyCap: il tetto è per carta logica
// (catalogCardId), non per singola riga printing — 2x regular + 2x parallel
// dello stesso catalogCardId contano 4, non 2+2 "carte diverse" (Fase 4.1).
function copyBudget(deck, section, catalogCardId, excludeItem) {
  // Yu-Gi-Oh!: le 3 copie valgono per Main, Extra e Side insieme.
  const usedElsewhere = deck.cards
    .filter(card => (deck.game === 'yugioh' || card.section === section) && card.catalogCardId === catalogCardId && card !== excludeItem)
    .reduce((sum, card) => sum + Number(card.quantity || 0), 0);
  return Math.max(0, copyCap(deck, section) - usedElsewhere);
}
const ONE_PIECE_COLOR_LABELS = { Red: 'Rosso', Blue: 'Blu', Green: 'Verde', Purple: 'Viola', Black: 'Nero', Yellow: 'Giallo' };
const ONE_PIECE_COLORS = Object.keys(ONE_PIECE_COLOR_LABELS);
// Ordine dell'Extra Deck Yu-Gi-Oh!: un tipo sconosciuto va in fondo.
export function extraDeckRank(type) {
  const value = String(type || '').toLowerCase();
  if (value.includes('fusion')) return 0;
  if (value.includes('synchro')) return 1;
  if (value.includes('xyz')) return 2;
  if (value.includes('link')) return 3;
  return 4;
}
// "Green Yellow" (multicolore scritto dalla fonte con lo spazio) -> ["Green","Yellow"].
const onePieceColorList = value => splitOnePieceColors(value).map(color => color[0].toUpperCase() + color.slice(1));
function colorLabel(color) { return ONE_PIECE_COLOR_LABELS[color] || color; }
function coarseCardType(rawType) { const type = String(rawType || '').toLowerCase(); if (!type) return ''; if (type.includes('spell')) return 'spell'; if (type.includes('trap')) return 'trap'; return 'monster'; }
function readTypeCache() { try { const value = JSON.parse(localStorage.getItem(CARD_TYPE_CACHE_KEY) || '{}'); return value && typeof value === 'object' ? value : {}; } catch { return {}; } }
function writeTypeCache(map) { try { localStorage.setItem(CARD_TYPE_CACHE_KEY, JSON.stringify(map)); } catch {} }
function readCelebratedDecks() { try { const value = JSON.parse(localStorage.getItem(DECK_100_CELEBRATED_KEY) || '[]'); return new Set(Array.isArray(value) ? value : []); } catch { return new Set(); } }
function writeCelebratedDecks(set) { try { localStorage.setItem(DECK_100_CELEBRATED_KEY, JSON.stringify([...set])); } catch {} }
function restrictionBadge(status) { const badges = { limited: ['1', 'Limitata a 1 copia'], 'semi-limited': ['2', 'Semi-limitata a 2 copie'], forbidden: ['⊘', 'Proibita'] }, badge = badges[status]; return badge ? `<i class="deck-ban-badge ${status}" title="${badge[1]} nel formato TCG Advanced" aria-label="${badge[1]} nel formato TCG Advanced">${badge[0]}</i>` : ''; }
function ownershipLabel(info) {
  const parts = [];
  if (info.ownedMine > 0) parts.push(`${info.ownedMine} possedute`);
  if (info.borrowed > 0) {
    const names = (info.borrowedFrom || []).map(source => source.ownerName);
    parts.push(`${info.borrowed} in prestito${names.length === 1 ? ` da ${names[0]}` : names.length ? ` da ${names.length} membri` : ''}`);
  }
  return parts.join(' · ');
}
function missingRow(row, currentUser, { readonly = false, choice = null } = {}) {
  const owners = row.owners || (row.best ? [row.best] : []);
  const owner = owners.find(candidate => candidate.ownerSlug === choice?.ownerSlug) || row.best;
  const profile = owner ? member(owner.ownerSlug) : null, ownership = ownershipLabel(row);
  const picker = !readonly && owners.length > 1
    ? `<select class="missing-owner-select" data-deck-owner="${esc(row.catalogCardId)}" aria-label="Scegli da chi richiedere ${esc(row.cardName)}">${owners.map(candidate => `<option value="${esc(candidate.ownerSlug)}" ${candidate.ownerSlug === owner?.ownerSlug ? 'selected' : ''}>${esc(candidate.ownerName)} · ne ha ${candidate.quantity}</option>`).join('')}</select>`
    : owner ? `<em><i class="mini-avatar member-${esc(owner.ownerSlug)}">${initials(profile?.name || owner.ownerName || '?')}</i>${esc(owner.ownerName)} ne ha ${owner.quantity}</em>` : '<em>Nessuna copia disponibile nel team</em>';
  const preAgreed = !readonly && owner ? `<label class="missing-pre-agreed"><input type="checkbox" data-deck-pre-agreed="${esc(row.catalogCardId)}" ${choice?.preAgreed ? 'checked' : ''}> Ci siamo già accordati</label>` : '';
  return `<article class="missing-card"><div>${row.imageUrl ? `<img src="${esc(row.imageUrl)}" alt="">` : icon('card')}<span><strong>${esc(row.cardName)}</strong><small>Disponibili per il mazzo ${row.owned} di ${row.quantity} · mancano ${row.missing}${ownership ? ` (${esc(ownership)})` : ''}</small>${picker}${preAgreed}</span></div>${owner && !readonly ? `<button class="btn secondary small" data-deck-request="${esc(row.catalogCardId)}" ${owner.ownerSlug === currentUser ? 'disabled' : ''}>Richiedi</button>` : ''}</article>`;
}
