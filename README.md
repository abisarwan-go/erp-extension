# Wise Time — extension Brave / Chrome

Extension : **timer d’activité**, **horaires de prière**, synchro temps réel avec un backend (JWT, WebSocket).

## Partager ou dupliquer le projet (copier-coller)

1. Copie **tout le dépôt** (racine du projet, là où se trouve `manifest.json`) où tu veux (autre machine, ZIP, nouveau dépôt Git).
2. Dans la copie : `bun install` puis `bun run build`, puis charge l’extension non empaquetée dans le navigateur (voir plus bas).
3. Pour un dépôt Git public : dans la copie, `git init`, ajoute le remote, commit, push. Aucun lien symbolique ni outil spécial n’est nécessaire.

## Fonctionnalités

- Connexion (JWT) via le **popup** ; API via le **service worker**
- **Overlay** sur les pages `http` / `https` (permission hôte large)
- **Side panel** et **mini fenêtre** optionnelles
- WebSocket pour l’événement en cours
- Compte à rebours des prières

## Prérequis

- [Bun](https://bun.sh)
- Brave ou Chrome / Chromium récent
- Backend compatible (`/auth/login`, `/auth/me`, `/events/current/now`, `/prayer-times/…`, WebSocket `/ws`, etc.)

---

## Build et installation manuelle (Brave / Chrome)

L’extension se charge en **mode développeur** avec le dossier **après** compilation.

### 1. Dépendances

```bash
cd chemin/vers/erp-extension
bun install
```

### 2. Build

```bash
bun run build
```

Fichiers générés (à côté de `manifest.json`) : `background.js`, `popup.js`, `content.js`, `sidepanel.js`.

### 3. Mode développeur

- **Brave** : barre d’adresse → `brave://extensions` → activer **Mode développeur**
- **Chrome** : `chrome://extensions` → **Mode développeur**

### 4. Charger l’extension

**Charger l’extension non empaquetée** → choisir le dossier qui contient **directement** `manifest.json` (après le build).

### 5. Après un changement de code

```bash
bun run build
```

Puis sur la page des extensions : **Actualiser** l’extension (icône circulaire).

### 6. Watch (optionnel)

```bash
bun run dev
```

Recompiler à chaque sauvegarde ; pense à actualiser l’extension dans le navigateur.

### 7. Dépannage

| Problème | Piste |
|----------|--------|
| Erreur au chargement | `manifest.json` présent + `.js` générés par `bun run build` |
| Pas d’API | `config.ts`, backend, CORS, HTTPS/WSS |
| Pas d’overlay | `manifest.json`, console de la page (F12) |
| Service worker | Extensions → Détails → inspecter le service worker |

---

## Configuration

Éditer `config.ts` (`USE_LOCAL_BACKEND`, `API_BASE_URL`, `WS_BASE_URL`).  
Modèle : `config.example.ts` (copier vers `config.ts` si besoin).

## Permissions

`http://*/*` et `https://*/*` dans le manifest (overlay partout) + `sidePanel` si utilisé.

## Icônes

Voir `icons/README.md` (minimum `icons/icon16.png`).

## Licence

[MIT](./LICENSE)
