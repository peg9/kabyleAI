# KabyleAI

Application Android hors ligne : traduction français → kabyle (NLLB-200), synthèse vocale (Matoub-82M), reconnaissance vocale (Fadhma-300M). Les trois modèles tournent avec ONNX Runtime. Kotlin, Java, Jetpack Compose. Package `com.kabyleai.app`.

Réponds en français. Le README, la doc et les commentaires sont en français.

## Commandes

- Compiler : `gradle :app:assembleDebug` (pas de wrapper dans le dépôt, voir docs/COMPILER.md)
- Installer sur téléphone rooté (Termux) : `./build_install.sh [dossier_matoub [dossier_nllb]]`, `SKIP_BUILD=1` pour copier les modèles seulement
- Export Matoub : `python export_matoub_onnx.py` (variables `MATOUB_MODEL`, `MATOUB_OUT_DIR`)
- Export NLLB : `NLLB_OUT_DIR=... python export_nllb_onnx.py`
- Qualité NLLB (PyTorch, sans ONNX) : `python nllb_test.py [fichier_phrases]`
- Test Python : `python -m pytest tests/`
- Tokenizer Java contre Hugging Face : `tools/nllb/TokenizerCheck.java`

## Pièges

- `gradle.properties` force `android.aapt2FromMavenOverride` vers le chemin Termux. Sur Linux, Windows et macOS, la compilation échoue tant que cette ligne n'est pas commentée. Ne commite pas la ligne commentée.
- Les modèles ONNX ne sont pas dans le dépôt. Seul `app/src/main/assets/matoub/vocab.json` est livré dans l'APK.
- Le Python de Termux plante pendant l'export (PyTorch). Passe par Ubuntu sous proot-distro, voir docs/MODELES.md.
- Les scripts `*.sh` et `*.py` utilisent `$HOME/projects/KabyleAI` et `~/kabyle-models` en dur. Ils visent le téléphone, pas ce conteneur.
- Seuls les chemins Termux ont été exécutés. Les procédures Linux et Windows de COMPILER.md ne sont pas vérifiées.
- Le décodeur NLLB n'a pas de cache KV : les phrases longues sont lentes. Fadhma travaille sur une fenêtre fixe de 4 s à 16 kHz. La synthèse ignore chiffres et symboles.

## Code

- Traduction : `NllbTranslator.java` (trois graphes ONNX), tokenizers `BpeTokenizer.java` et `UnigramTokenizer.java`.
- Synthèse : `MatoubTts.kt` (deux graphes), `MatoubTokenizer.kt` (phonétisation), `TtsTextCleaner.java`.
- Modèles installés : `ModelCatalog.java` liste les fichiers attendus, `ModelImporter.java` les copie, `ModelSource.java` et `SafModelSource.java` fournissent l'origine.
- Reconnaissance : `MainActivity.kt`.

Les scripts `matoub_*.sh`, `test_matoub_*.py`, `connect_matoub_tts.sh`, `cleanup_kabyleai.sh` et `push_github.sh` sont des outils de mise au point. Ne les modifie pas sans demande.

## Documentation à lire à la demande

- docs/COMPILER.md : compilation Linux, Windows, Termux, erreurs fréquentes
- docs/MODELES.md : export et installation des trois modèles
- docs/ARCHITECTURE.md : fonctionnement interne
