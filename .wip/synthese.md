# Synthèse — ce qui reste

La recherche commune, la fiche, l’historique, la discussion et les statistiques sont livrés. Le contrat visuel vit dans `desktop/DESIGN.md` (§5 Split, `UnitSearch`, §12), la méthode de l’IA dans `server/utils/prompts/about.md`.

## Avant de publier

- **Serveur et Desktop ensemble.** `POST /workflows` n’accepte plus que du JSON : un ancien Desktop ne peut plus générer, y compris dans les actions de masse.
- **Essai avec le vrai modèle**, sur trois dossiers de démonstration (dette, réclamation ouverte, lot vacant) : lancer chaque demande proposée, puis contester une fois à tort et une fois à raison. L’IA doit maintenir, puis corriger, en citant un fait visible dans l’historique.
- **Mémoire** : laisser une discussion 11 minutes, puis poser une question qui dépend du premier échange.

## Hors périmètre, à décider

« Discussion rapide » et les assistants publics oublient aussi la conversation après 10 minutes d’inactivité. Le mécanisme existe (`history` dans `StreamCopilotOptions`) ; `POST /chat` ne l’utilise pas.
