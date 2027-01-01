/**
 * senrapublication.js (processus principal) : publie l'état du serveur et les patch notes.
 *
 * La clé GitHub est chiffrée par le système (safeStorage) dans le dossier du launcher, sur le PC du propriétaire.
 * Elle ne retourne jamais dans la page une fois enregistrée.
 */
const { app, ipcMain, safeStorage } = require('electron')
const fs = require('fs')
const path = require('path')
const { URL_API, nettoyer, nettoyerNote } = require('./senradepot')

const fichierCle = () => path.join(app.getPath('userData'), 'senra-cle.bin')

class ErreurPublication extends Error {
    constructor(code, message){
        super(message)
        this.code = code
    }
}

function lireCle(){
    try {
        return safeStorage.decryptString(fs.readFileSync(fichierCle()))
    } catch {
        return null
    }
}

async function appeler(methode, cle, corps){
    let reponse
    try {
        reponse = await fetch(URL_API, {
            method: methode,
            cache: 'no-store',
            signal: AbortSignal.timeout(15000),
            headers: {
                'Authorization': `Bearer ${cle}`,
                'Accept': 'application/vnd.github+json',
                'User-Agent': 'senra-launcher',
                ...(corps ? { 'Content-Type': 'application/json' } : {})
            },
            body: corps ? JSON.stringify(corps) : undefined
        })
    } catch {
        throw new ErreurPublication('reseau', 'GitHub ne répond pas. Vérifie ta connexion et réessaie.')
    }
    if(reponse.status === 401){
        throw new ErreurPublication('cle', 'GitHub refuse ta clé : elle est fausse ou expirée. Colle une nouvelle clé.')
    }
    return reponse
}

function appliquer(accueil, changement){
    switch(changement.type){
        case 'serveur':
            return nettoyer({ ...accueil, serveur: changement.serveur, staff: changement.staff })
        case 'note': {
            const note = nettoyerNote(changement.note)
            const existe = accueil.notes.some(n => n.id === note.id)
            return nettoyer({ ...accueil, notes: existe ? accueil.notes.map(n => n.id === note.id ? note : n) : [note, ...accueil.notes] })
        }
        case 'supprimerNote':
            return { ...accueil, notes: accueil.notes.filter(n => n.id !== changement.id) }
        default:
            throw new ErreurPublication('interne', 'Changement inconnu.')
    }
}

const RESUMES = { serveur: 'État du serveur', note: 'Patch note', supprimerNote: 'Patch note retiré' }

async function publier(changement){
    const cle = lireCle()
    if(cle == null){
        throw new ErreurPublication('cle', 'Il faut d\'abord enregistrer ta clé GitHub.')
    }
    // on repart toujours du fichier en ligne ; s'il a bougé entre-temps (409), on recommence
    for(let essai = 0; essai < 3; essai++){
        const lecture = await appeler('GET', cle)
        let actuel = null, sha
        if(lecture.ok){
            const fichier = await lecture.json()
            sha = fichier.sha
            try {
                actuel = JSON.parse(Buffer.from(fichier.content, 'base64').toString('utf8'))
            } catch {
                throw new ErreurPublication('fichier', 'Le fichier en ligne est abîmé : rien n\'a été changé.')
            }
        } else if(lecture.status !== 404){
            throw new ErreurPublication('github', `GitHub a répondu une erreur (${lecture.status}). Réessaie dans un instant.`)
        }
        const accueil = appliquer(nettoyer(actuel), changement)
        const envoi = await appeler('PUT', cle, {
            message: RESUMES[changement.type],
            content: Buffer.from(JSON.stringify(accueil, null, 2) + '\n', 'utf8').toString('base64'),
            sha
        })
        if(envoi.ok){
            return accueil
        }
        if(envoi.status === 403 || envoi.status === 404){
            throw new ErreurPublication('cle', 'Ta clé n\'a pas accès au dépôt senra-accueil. Vérifie qu\'il existe, qu\'il est choisi dans ta clé, et que « Contents » est en « Read and write ».')
        }
        if(envoi.status !== 409){
            throw new ErreurPublication('github', `GitHub a répondu une erreur (${envoi.status}). Réessaie dans un instant.`)
        }
    }
    throw new ErreurPublication('github', 'Le fichier en ligne change en même temps. Réessaie dans un instant.')
}

exports.installer = function(){
    ipcMain.handle('senraClePresente', () => lireCle() != null)

    ipcMain.handle('senraCleEnregistrer', (event, cle) => {
        const propre = String(cle ?? '').trim()
        if(!/^(github_pat_|ghp_)\w{20,}$/.test(propre)){
            return { ok: false, message: 'Ça ne ressemble pas à une clé GitHub : elle commence par « github_pat_ ».' }
        }
        if(!safeStorage.isEncryptionAvailable()){
            return { ok: false, message: 'Ton système ne permet pas de ranger la clé de façon sûre.' }
        }
        fs.writeFileSync(fichierCle(), safeStorage.encryptString(propre))
        return { ok: true }
    })

    ipcMain.handle('senraPublier', async (event, changement) => {
        try {
            return { ok: true, accueil: await publier(changement) }
        } catch(err) {
            if(err.code === 'cle'){
                fs.rmSync(fichierCle(), { force: true })
            }
            return { ok: false, code: err.code || 'interne', message: err instanceof ErreurPublication ? err.message : 'La publication a échoué. Réessaie.' }
        }
    })
}
