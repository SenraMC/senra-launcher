/**
 * senradepot.js : le fichier en ligne de l'accueil (état du serveur et patch notes).
 *
 * Il vit dans un dépôt à part, sans rien d'autre : la clé du bouton « État du serveur » n'a le droit d'écrire que là,
 * jamais dans le dépôt qui distribue les mods et le launcher.
 * Utilisé par le processus principal (senrapublication.js) et par la page (senraaccueil.js).
 */
const DEPOT = 'SenraMC/senra-accueil'
const FICHIER = 'accueil.json'

// essais : un serveur local seulement (la clé ne doit jamais pouvoir partir ailleurs que chez GitHub)
const local = adresse => /^http:\/\/(localhost|127\.0\.0\.1):\d+\//.test(adresse || '') ? adresse : null

exports.URL_ACCUEIL = local(process.env.SENRA_ACCUEIL_URL) || `https://raw.githubusercontent.com/${DEPOT}/main/${FICHIER}`
exports.URL_API = local(process.env.SENRA_ACCUEIL_API) || `https://api.github.com/repos/${DEPOT}/contents/${FICHIER}`

// Comptes Minecraft qui voient le menu « État du serveur » et l'éditeur de patch notes.
// Ce n'est qu'un affichage : sans la clé, rien ne peut être publié.
exports.PROPRIETAIRES = ['ce60bdbf10c34656975fccf9c7f301b9']

const SECTIONS = exports.SECTIONS = ['ajouts', 'modifications', 'corrections']
const texte = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const lignes = (v, max, nombre) => (Array.isArray(v) ? v : []).map(l => texte(l, max)).filter(l => l !== '').slice(0, nombre)

const nettoyerNote = exports.nettoyerNote = function(n){
    const note = {
        id: texte(n?.id, 40),
        titre: texte(n?.titre, 60),
        date: /^\d{4}-\d{2}-\d{2}$/.test(n?.date) ? n.date : ''
    }
    SECTIONS.forEach(s => note[s] = lignes(n?.[s], 300, 60))
    return note
}

/** Remet le fichier en ligne dans une forme sûre, quoi qu'il contienne. */
exports.nettoyer = function(brut){
    return {
        serveur: {
            // seul un « false » écrit noir sur blanc ferme le serveur
            ouvert: brut?.serveur?.ouvert !== false,
            message: texte(brut?.serveur?.message, 32)
        },
        staff: lignes(brut?.staff, 16, 50),
        notes: (Array.isArray(brut?.notes) ? brut.notes : []).map(nettoyerNote).filter(n => n.id && n.titre).slice(0, 30)
    }
}
