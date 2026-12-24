# Maisonnée

L’organisateur du foyer : agenda, tâches, préparatifs et rituels, partagés en famille, avec un espace privé (perso et pro) par adulte. Web app installable sur téléphone et ordinateur.

## Ce que fait l’app

- **Aujourd’hui** : programme, tâches du jour, préparatifs en cours, rituels à planifier.
- **Calendrier** (mois, semaine) et **Tâches**, filtrables par personne.
- **Préparatifs** : chaque événement peut avoir des étapes (J-21, J-7…), transformées en tâches datées. Délai court : elles sont resserrées. Événement déplacé : elles suivent. Routine : elles se recréent à chaque date.
- **Rituels** : « un week-end par mois ». L’app repère les périodes sans rien de prévu, classe les dates libres, propose des idées et planifie avec les préparatifs.
- **Routine** : la semaine type du foyer, avec saisie rapide, préparatifs de la veille et mise en pause pendant les vacances.
- **Modèles du foyer** : la liste d’un événement peut devenir un modèle réutilisable.
- **Rappels** sur téléphone et ordinateur : point du matin, préparatifs la veille au soir, alerte avant un événement. Chacun règle ses horaires.
- **Assistant** : chacun relie son propre Claude, ChatGPT ou autre client MCP. Aucune clé API.

## Pourquoi un connecteur plutôt qu’un chat intégré

Anthropic [n’autorise pas](https://code.claude.com/docs/en/legal-and-compliance) une app tierce à utiliser l’abonnement Claude de ses utilisateurs. Maisonnée fait donc l’inverse : elle expose un serveur MCP (`/mcp`, OAuth 2.1 avec PKCE) que chacun ajoute à son assistant. La conversation a lieu dans l’assistant, avec l’abonnement de la personne, et le résultat s’écrit dans l’app.

L’assistant a exactement les droits de la personne connectée. L’accès se coupe depuis la page Assistant.

## Lancer en local

```bash
npm install
```

```bash
npm run dev
```

Puis ouvrir http://localhost:3000. Les données sont dans `data/maisonnee.db`.

## Mettre en ligne

Il faut une adresse HTTPS publique pour utiliser l’app sur téléphone et relier un assistant. Avec Vercel et une base Turso :

1. Dans Vercel, importer ce dépôt. Sur l’écran d’import, ajouter la variable `CRON_SECRET` (16 caractères ou plus, au hasard) puis déployer. Ce premier déploiement échoue : la base n’existe pas encore.
2. Dans le projet, onglet Storage, créer une base Turso et la relier au projet. Ses variables sont ajoutées automatiquement.
3. Relancer le déploiement. Les tables se créent pendant le build.
4. Ouvrir l’app et créer le foyer tout de suite : seul le premier foyer s’inscrit librement, ensuite il faut une invitation (ou `SIGNUP_CODE`, voir `.env.example`).

Vercel publie la branche `main`.

Sur un serveur avec disque persistant, `npm run build` puis `npm start` suffisent, sans Turso.

### Rappels

- Sur Vercel, `vercel.json` déclare un passage tous les quarts d’heure (Vercel Schedules, en bêta, formule gratuite comprise). Un rappel peut donc arriver avec un quart d’heure de décalage, parfois un peu plus.
- Sur un serveur classique, l’app s’en charge elle-même chaque minute, sans réglage.
- Sur iPhone et iPad, les notifications ne marchent que si l’app est ajoutée à l’écran d’accueil et ouverte depuis son icône.
- Se déconnecter d’un appareil y coupe les rappels.

Mot de passe oublié : `npm run reset-password -- adresse@example.com`.

## Code

| Dossier | Rôle |
| --- | --- |
| `src/lib` | Logique pure : dates, récurrences, préparatifs, rituels |
| `src/server/service.ts` | Toutes les opérations et la règle de confidentialité, communes aux écrans et à l’assistant |
| `src/server/mcp.ts`, `oauth.ts` | Connecteur pour les assistants |
| `src/lib/reminders.ts`, `src/server/push.ts` | Choix des rappels à envoyer, puis envoi |
| `src/app`, `src/components` | Écrans |
| `src/db/schema.ts`, `drizzle/` | Modèle de données et migrations (`npm run db:generate` après un changement) |

```bash
npm test
```

```bash
npm run typecheck
```
