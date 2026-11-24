# EVOLYS CV Studio — Guide d’Intégration API, Paiement (FedaPay) & Authentification

Ce document récapitule tous les points d’intégration backend/frontend pour configurer vos clés API en local (`.env`) ou sur **Vercel** (`Project Settings → Environment Variables`).

---

## 1. Paiements d’Abonnement — FedaPay (Mobile Money & Carte)

- **Tarifs configurés dans `server/app.ts`** :
  - **Essai gratuit** : `7 jours` (sans carte requise à l’inscription)
  - **Standard** : `0,99 $ / mois` (`600 FCFA / mois` en XOF)
  - **Premium** : `2,99 $ / mois` (`1 800 FCFA / mois` en XOF)

### Où coller vos clés FedaPay
Ajoutez ces variables dans **Vercel → Settings → Environment Variables** (ou dans votre `.env` local, basé sur `.env.example`) :

| Variable d’environnement | Valeur / Exemple | Rôle |
| --- | --- | --- |
| `FEDAPAY_ENVIRONMENT` | `sandbox` ou `live` | Bascule automatiquement entre `sandbox-api.fedapay.com/v1` et `api.fedapay.com/v1` |
| `FEDAPAY_PUBLIC_KEY` | `pk_sandbox_...` ou `pk_live_...` | Clé publique FedaPay |
| `FEDAPAY_SECRET_KEY` | `sk_sandbox_...` ou `sk_live_...` | **Clé secrète serveur uniquement** (Bearer token vers API FedaPay) |
| `FEDAPAY_WEBHOOK_SECRET` | `wh_sec_...` | Secret HMAC-SHA256 pour vérifier l’en-tête `X-FedaPay-Signature` |

### Points d’entrée backend (`server/app.ts`)
- **Statut & clés détectées** : `GET /api/billing/provider-status`
- **Création transaction + lien checkout** : `POST /api/billing/create-checkout-session`
  - Appelle `POST {apiBaseUrl}/transactions` puis `POST {apiBaseUrl}/transactions/{id}/token` et redirige directement vers `checkoutUrl` (l’utilisateur choisit lui-même son moyen de paiement directement sur la page FedaPay)
- **Confirmation retour paiement** : `POST /api/billing/confirm-session`
  - Vérifie `GET {apiBaseUrl}/transactions/{id}` (`status === 'approved' | 'transferred'`)
- **Webhook serveur FedaPay** : `POST /api/billing/fedapay-webhook`
  - URL à renseigner dans votre tableau de bord FedaPay (Webhooks) :
    - Production Vercel : `https://evolys-ai-app.vercel.app/api/billing/fedapay-webhook`
    - AI Studio Shared : `https://ais-pre-upeigkzfcuqaydvxhqvlce-361480159992.europe-west3.run.app/api/billing/fedapay-webhook`

---

## 2. Authentification — Firebase (Google / Apple / Gmail) & OTP Serveur

### A. Firebase Auth & Gmail OAuth (Client Web)
- **Fichier de configuration SDK** : `/firebase-applet-config.json` (Projet Firebase `gen-lang-client-0439638696`)
- **Code client d’authentification** : `/src/firebase.ts`
- **Scope Gmail activé** : `https://www.googleapis.com/auth/gmail.compose` (envoi direct de candidatures depuis l’app)
- **Sécurité pop-up Vercel** : En-tête `Cross-Origin-Opener-Policy: same-origin-allow-popups` configuré dans `/vercel.json`.

#### Étape obligatoire dans Firebase Console pour Vercel (`auth/unauthorized-domain`)
1. Ouvrez **Firebase Console** → projet `gen-lang-client-0439638696`.
2. Allez dans **Authentication → Settings → Authorized domains → Add domain**.
3. Ajoutez **`evolys-ai-app.vercel.app`** (ainsi que votre domaine personnalisé si vous en ajoutez un).
4. Pour **Connexion Apple**, activez le fournisseur **Apple** dans **Authentication → Sign-in method** avec votre Apple Services ID.

### B. Authentification E-mail / Téléphone + OTP (Backend Express)
- **Endpoints (`server/app.ts`)** :
  - `POST /api/auth/register` (hachage `scrypt` + code OTP à 6 chiffres)
  - `POST /api/auth/verify-otp` (retourne un jeton Bearer HMAC-SHA256)
  - `POST /api/auth/resend-otp`
  - `POST /api/auth/login`
  - `GET /api/auth/me`
- **Variable d’environnement (serveur)** :
  - `AUTH_SESSION_SECRET` : chaîne secrète aléatoire (32+ caractères) pour signer les jetons de session OTP.

---

## 3. API LinkedIn — OAuth 2.0 / OpenID Connect (Import Profil -> CV)

Permet aux candidats de récupérer leur identité vérifiée LinkedIn (`nom`, `prénom`, `e-mail`, `photo`, `pays`) directement depuis l’accueil ou l’éditeur de CV.

### Où coller vos clés LinkedIn
Dans **LinkedIn Developer Portal** (`https://www.linkedin.com/developers/apps`) :
1. Activez le produit **Sign In with LinkedIn using OpenID Connect** (scopes : `openid profile email`).
2. Copiez vos identifiants dans **Vercel → Environment Variables** (ou `.env` local) :

| Variable d’environnement | Rôle |
| --- | --- |
| `LINKEDIN_CLIENT_ID` | Client ID de votre application LinkedIn |
| `LINKEDIN_CLIENT_SECRET` | **Client Secret serveur uniquement** (ne jamais exposer côté React) |

3. Ajoutez ces **Authorized redirect URLs** exactes dans l’onglet **Auth** de votre app LinkedIn :
   - **Production Vercel** : `https://evolys-ai-app.vercel.app/api/linkedin/callback`
   - **AI Studio Dev** : `https://ais-dev-upeigkzfcuqaydvxhqvlce-361480159992.europe-west3.run.app/api/linkedin/callback`
   - **AI Studio Shared** : `https://ais-pre-upeigkzfcuqaydvxhqvlce-361480159992.europe-west3.run.app/api/linkedin/callback`

### Endpoints backend (`server/app.ts`) & Client (`src/utils/api.ts`)
- `GET /api/linkedin/status` : indique si `LINKEDIN_CLIENT_ID` et `LINKEDIN_CLIENT_SECRET` sont configurés.
- `GET /api/linkedin/auth-url` : génère l’URL d’autorisation avec `state` signé HMAC.
- `GET /api/linkedin/callback` : échange le `code` contre un jeton auprès de `https://www.linkedin.com/oauth/v2/accessToken`, interroge `https://api.linkedin.com/v2/userinfo` et renvoie le profil via `postMessage` au pop-up client.

---

## 4. Moteurs IA Open-Source & Secours (`server/aiEngine.ts`)

Pour fonctionner sans blocage de quota, le routeur IA interroge dans l’ordre :
1. **Serveur Open-Source dédié** (`OPEN_SOURCE_AI_BASE_URL`, `OPEN_SOURCE_AI_API_KEY`, `OPEN_SOURCE_AI_MODEL`)
2. **Fournisseurs Open-Source rapides** (`GROQ_API_KEY`, `HUGGINGFACE_API_KEY`, `OPENROUTER_API_KEY`, `TOGETHER_API_KEY`)
3. **Secours Gemini** (`GEMINI_API_KEY`)
4. **Moteur NLP local déterministe EVOLYS** (toujours disponible hors-ligne / sans clé).

---

## 5. Résumé des variables à coller sur Vercel

```env
# Application URL
APP_URL=https://evolys-ai-app.vercel.app

# Sessions OTP
AUTH_SESSION_SECRET=<chaine-aleatoire-64-caracteres>

# FedaPay
FEDAPAY_ENVIRONMENT=sandbox
FEDAPAY_PUBLIC_KEY=pk_sandbox_...
FEDAPAY_SECRET_KEY=sk_sandbox_...
FEDAPAY_WEBHOOK_SECRET=wh_sec_...

# LinkedIn API (OpenID Connect)
LINKEDIN_CLIENT_ID=...
LINKEDIN_CLIENT_SECRET=...

# IA (optionnel : moteur NLP local actif même sans clé)
GROQ_API_KEY=...
GEMINI_API_KEY=...
```
