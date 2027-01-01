/**
 * senraaccueil.js : état du serveur, patch notes, et les outils du propriétaire (menu d'état, éditeur).
 *
 * Le fichier en ligne (voir senradepot.js) est relu toutes les minutes et à chaque clic sur Jouer.
 * Sans réseau, la dernière version connue reste en place ; jamais lue, le serveur est considéré ouvert.
 */
const SenraDepot = require('./assets/js/senradepot')

const RELECTURE_ACCUEIL = Number(process.env.SENRA_SURVEILLANCE_MS) || 60000
const NOMS_SECTIONS = { ajouts: 'Ajouts', modifications: 'Modifications', corrections: 'Corrections' }
const el = id => document.getElementById(id)

let accueil = SenraDepot.nettoyer(lireMemoire('senraAccueil'))
let pingServeur = null
let noteModifiee = null
let choixOuvert = true
let apresCle = null

function lireMemoire(cle){
    try {
        return JSON.parse(localStorage.getItem(cle))
    } catch {
        return null
    }
}

function estProprietaire(){
    const compte = ConfigManager.getSelectedAccount()
    return compte != null && SenraDepot.PROPRIETAIRES.includes(String(compte.uuid).replace(/-/g, ''))
}

/** Le bouton Jouer est-il fermé pour ce compte ? */
function jouerBloque(){
    if(accueil.serveur.ouvert || estProprietaire()){
        return false
    }
    const pseudo = ConfigManager.getSelectedAccount()?.displayName?.toLowerCase()
    return !accueil.staff.some(s => s.toLowerCase() === pseudo)
}

async function relireAccueil(){
    try {
        const reponse = await fetch(`${SenraDepot.URL_ACCUEIL}?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(5000) })
        if(reponse.ok){
            recevoirAccueil(await reponse.json())
        }
    } catch(err) {
        loggerLanding.warn('État du serveur et patch notes injoignables, dernière version connue gardée.', err)
    }
}

function recevoirAccueil(brut){
    const avant = JSON.stringify(accueil.notes)
    accueil = SenraDepot.nettoyer(brut)
    localStorage.setItem('senraAccueil', JSON.stringify(accueil))
    afficherEtat()
    if(JSON.stringify(accueil.notes) !== avant){
        afficherNotes()
    }
}

/* ---------- état du serveur ---------- */

function afficherEtat(){
    const ferme = !accueil.serveur.ouvert
    const point = el('senraPointServeur')
    point.classList.toggle('attente', ferme)
    point.classList.toggle('ferme', !ferme && !pingServeur?.enLigne)
    if(ferme){
        el('senraTexteServeur').textContent = 'En développement'
        el('senraDetailServeur').textContent = accueil.serveur.message || 'Ouverture bientôt'
    } else if(pingServeur == null){
        el('senraTexteServeur').textContent = 'Connexion…'
        el('senraDetailServeur').textContent = 'au serveur'
    } else if(pingServeur.enLigne){
        el('senraTexteServeur').textContent = 'En ligne'
        el('senraDetailServeur').textContent = `${pingServeur.joueurs} joueur${pingServeur.joueurs > 1 ? 's' : ''}`
    } else {
        el('senraTexteServeur').textContent = 'Hors ligne'
        el('senraDetailServeur').textContent = 'Serveur injoignable'
    }
    const chef = estProprietaire()
    document.body.toggleAttribute('data-proprietaire', chef)
    el('senraEtat').disabled = !chef
    el('senraEcrire').hidden = !chef || !el('senraEditeur').hidden
    if(!chef){
        ouvrirPanneau(false)
    }
    majBoutonJouer()
}

/** Appelé par landing.js après chaque ping du serveur de jeu. */
function noterPing(resultat){
    pingServeur = resultat
    afficherEtat()
}

/** Appelé par landing.js quand le compte change. */
function compteChange(){
    if(!estProprietaire() && !el('senraEditeur').hidden){
        fermerEditeur()
    }
    afficherEtat()
    afficherNotes()
}

/* ---------- patch notes ---------- */

function dateFr(iso){
    if(!iso){
        return ''
    }
    const d = new Date(`${iso}T12:00:00`)
    const options = { day: 'numeric', month: 'long' }
    if(d.getFullYear() !== new Date().getFullYear()){
        options.year = 'numeric'
    }
    return d.toLocaleDateString('fr-FR', options).replace(/^1 /, '1er ')
}

function resumeNote(note){
    const mots = { ajouts: 'ajout', modifications: 'modification', corrections: 'correction' }
    const parties = SenraDepot.SECTIONS.filter(s => note[s].length > 0).map(s => `${note[s].length} ${mots[s]}${note[s].length > 1 ? 's' : ''}`)
    return parties.length > 1 ? `${parties.slice(0, -1).join(', ')} et ${parties.at(-1)}` : (parties[0] || dateFr(note.date))
}

function noeud(balise, classe, texte){
    const n = document.createElement(balise)
    if(classe){
        n.className = classe
    }
    if(texte != null){
        n.textContent = texte
    }
    return n
}

function contenuNote(note){
    const morceaux = []
    for(const s of SenraDepot.SECTIONS){
        if(note[s].length > 0){
            const liste = noeud('ul')
            liste.append(...note[s].map(l => noeud('li', '', l)))
            morceaux.push(noeud('h3', '', NOMS_SECTIONS[s]), liste)
        }
    }
    if(estProprietaire()){
        const modifier = noeud('button', 'discret', 'Modifier')
        modifier.type = 'button'
        modifier.onclick = () => ouvrirEditeur(note)
        morceaux.push(modifier)
    }
    return morceaux
}

function afficherNotes(){
    const [derniere, ...anciennes] = accueil.notes
    const chef = estProprietaire()
    el('senraCarteNotes').hidden = derniere == null && !chef
    el('senraCarteTitre').textContent = derniere?.titre ?? 'Aucun pour l\'instant'
    el('senraCarteResume').textContent = derniere ? resumeNote(derniere) : 'Écris le premier'
    el('senraNotesNeuf').hidden = derniere == null || localStorage.getItem('senraNotesLues') === derniere.id

    const zone = el('senraNotes')
    zone.replaceChildren()
    if(derniere == null){
        zone.append(noeud('p', 'date', 'Aucun patch note publié pour l\'instant.'))
        return
    }
    zone.append(noeud('h2', '', derniere.titre), noeud('p', 'date', dateFr(derniere.date)), ...contenuNote(derniere))
    for(const note of anciennes){
        const bloc = noeud('details', 'avant'), titre = noeud('summary')
        titre.append(noeud('b', '', note.titre), noeud('span', '', dateFr(note.date)))
        bloc.append(titre, ...contenuNote(note))
        zone.append(bloc)
    }
}

function ouvrirVolet(ouvert){
    const vue = el('landingContainer')
    if(vue.classList.contains('volet-ouvert') === ouvert){
        return
    }
    vue.classList.toggle('volet-ouvert', ouvert)
    el('senraCarteNotes').setAttribute('aria-expanded', String(ouvert))
    if(ouvert){
        ouvrirPanneau(false)
        if(accueil.notes.length > 0){
            localStorage.setItem('senraNotesLues', accueil.notes[0].id)
            el('senraNotesNeuf').hidden = true
        }
        el('senraNotes').scrollTop = 0
    }
    (ouvert ? el('senraFermerVolet') : el('senraCarteNotes')).focus({ preventScroll: true })
}

el('senraCarteNotes').onclick = () => ouvrirVolet(true)
el('senraFermerVolet').onclick = el('senraVoile').onclick = () => ouvrirVolet(false)

/* ---------- éditeur de patch notes (propriétaire) ---------- */

const champsEditeur = { ajouts: el('edAjouts'), modifications: el('edModifications'), corrections: el('edCorrections') }

function lireEditeur(){
    const note = { titre: el('edTitre').value }
    for(const [s, champ] of Object.entries(champsEditeur)){
        // les tirets et puces collés depuis un autre texte sont retirés
        note[s] = champ.value.split('\n').map(l => l.replace(/^\s*[-•*]\s+/, '').trim()).filter(l => l !== '')
    }
    return note
}

function ouvrirEditeur(note = null){
    noteModifiee = note
    // un nouveau patch note pas encore publié est gardé comme brouillon
    const contenu = note ?? lireMemoire('senraBrouillon') ?? {}
    el('edTitre').value = contenu.titre ?? ''
    for(const [s, champ] of Object.entries(champsEditeur)){
        champ.value = (contenu[s] ?? []).join('\n')
    }
    el('senraVoletTitre').textContent = note ? 'Modifier le patch note' : 'Nouveau patch note'
    el('edPublier').textContent = note ? 'Enregistrer pour tout le monde' : 'Publier pour tout le monde'
    el('edSupprimer').hidden = note == null
    el('edSupprimer').textContent = 'Supprimer'
    el('edErreur').hidden = true
    el('senraNotes').hidden = true
    el('senraEcrire').hidden = true
    el('senraEditeur').hidden = false
    el('edTitre').focus()
}

function fermerEditeur(){
    noteModifiee = null
    el('senraEditeur').hidden = true
    el('senraNotes').hidden = false
    el('senraVoletTitre').textContent = 'Patch notes'
    el('senraEcrire').hidden = !estProprietaire()
}

function erreurEditeur(message){
    el('edErreur').textContent = message
    el('edErreur').hidden = false
    el('edErreur').scrollIntoView({ block: 'center' })
}

el('senraEcrire').onclick = () => ouvrirEditeur()
el('edAnnuler').onclick = fermerEditeur
el('senraEditeur').oninput = () => {
    if(noteModifiee == null){
        localStorage.setItem('senraBrouillon', JSON.stringify(lireEditeur()))
    }
}

el('senraEditeur').onsubmit = async e => {
    e.preventDefault()
    const note = lireEditeur()
    if(SenraDepot.SECTIONS.every(s => note[s].length === 0)){
        erreurEditeur('Écris au moins un changement.')
        return
    }
    const maintenant = new Date()
    const jour = `${maintenant.getFullYear()}-${String(maintenant.getMonth() + 1).padStart(2, '0')}-${String(maintenant.getDate()).padStart(2, '0')}`
    note.id = noteModifiee?.id ?? `${jour}-${Date.now().toString(36)}`
    note.date = noteModifiee?.date ?? jour
    const nouveau = noteModifiee == null
    await envoyer({ type: 'note', note }, el('edPublier'), erreurEditeur, () => {
        if(nouveau){
            localStorage.removeItem('senraBrouillon')
        }
        fermerEditeur()
    })
}

el('edSupprimer').onclick = async () => {
    // deux clics : le premier demande confirmation
    if(el('edSupprimer').textContent === 'Supprimer'){
        el('edSupprimer').textContent = 'Confirmer la suppression'
        return
    }
    await envoyer({ type: 'supprimerNote', id: noteModifiee.id }, el('edSupprimer'), erreurEditeur, fermerEditeur)
}

/* ---------- menu « État du serveur » (propriétaire) ---------- */

function marquerChoix(ouvert){
    choixOuvert = ouvert
    document.querySelectorAll('#senraPanneau .choix').forEach(b => b.setAttribute('aria-checked', String((b.dataset.ouvert === 'oui') === ouvert)))
    el('senraReglagesFerme').hidden = ouvert
}

function ouvrirPanneau(ouvert, cle = false){
    const panneau = el('senraPanneau')
    if(ouvert && !estProprietaire()){
        return
    }
    if(!ouvert){
        apresCle = null
        el('senraCleValeur').value = ''
    } else {
        el('senraPanneauEtat').hidden = cle
        el('senraPanneauCle').hidden = !cle
        el('senraErreurEtat').hidden = true
        el('senraErreurCle').hidden = true
        if(!cle){
            marquerChoix(accueil.serveur.ouvert)
            el('senraMessage').value = accueil.serveur.message
            el('senraStaff').value = accueil.staff.join(', ')
        }
    }
    panneau.hidden = !ouvert
    el('senraEtat').setAttribute('aria-expanded', String(ouvert))
}

el('senraEtat').onclick = () => {
    const ouvrir = el('senraPanneau').hidden
    ouvrirVolet(false)
    ouvrirPanneau(ouvrir)
}
document.querySelectorAll('#senraPanneau .choix').forEach(b => b.onclick = () => marquerChoix(b.dataset.ouvert === 'oui'))

el('senraAppliquer').onclick = () => envoyer({
    type: 'serveur',
    serveur: { ouvert: choixOuvert, message: el('senraMessage').value },
    staff: el('senraStaff').value.split(/[\s,;]+/)
}, el('senraAppliquer'), message => {
    el('senraErreurEtat').textContent = message
    el('senraErreurEtat').hidden = false
}, () => ouvrirPanneau(false))

/** Publie un changement. Sans clé (ou clé refusée), demande la clé puis reprend toute seule. */
async function envoyer(changement, bouton, erreur, reussite){
    const libelle = bouton.textContent
    bouton.disabled = true
    bouton.textContent = 'Envoi…'
    let resultat
    try {
        resultat = await ipcRenderer.invoke('senraClePresente')
            ? await ipcRenderer.invoke('senraPublier', changement)
            : { ok: false, code: 'cle', message: '' }
    } finally {
        bouton.disabled = false
        bouton.textContent = libelle
    }
    if(resultat.ok){
        recevoirAccueil(resultat.accueil)
        // le propriétaire a forcément lu ce qu'il vient de publier
        if(accueil.notes.length > 0 && changement.type === 'note'){
            localStorage.setItem('senraNotesLues', accueil.notes[0].id)
            el('senraNotesNeuf').hidden = true
        }
        reussite()
    } else if(resultat.code === 'cle'){
        ouvrirPanneau(true, true)
        apresCle = () => envoyer(changement, bouton, erreur, reussite)
        el('senraErreurCle').textContent = resultat.message
        el('senraErreurCle').hidden = resultat.message === ''
        el('senraCleValeur').focus()
    } else {
        erreur(resultat.message)
    }
}

el('senraPanneauCle').onsubmit = async e => {
    e.preventDefault()
    const resultat = await ipcRenderer.invoke('senraCleEnregistrer', el('senraCleValeur').value)
    if(!resultat.ok){
        el('senraErreurCle').textContent = resultat.message
        el('senraErreurCle').hidden = false
        return
    }
    const suite = apresCle
    ouvrirPanneau(false)
    suite?.()
}
el('senraCleAnnuler').onclick = () => ouvrirPanneau(false)

document.addEventListener('keydown', e => {
    if(e.key !== 'Escape' || isOverlayVisible()){
        return
    }
    if(!el('senraPanneau').hidden){
        ouvrirPanneau(false)
    } else if(el('senraEditeur').hidden){
        ouvrirVolet(false)
    }
})

compteChange()
relireAccueil()
setInterval(relireAccueil, RELECTURE_ACCUEIL)
