#!/bin/sh
# Opens a file from "Export for Archi" with Archi's command line and saves it as an .archimate
# model, to check that Archi accepts it. Needs a local Archi 5 install.
#   .archimate files are loaded as Archi models (as File → Open… does);
#   .xml files are imported as exchange XML (as File → Import → Model From Open Exchange File… does).
#
#   sh scripts/archi-import-check.sh /Applications/Archi.app/Contents/MacOS/Archi model.archimate
#   sh scripts/archi-import-check.sh /Applications/Archi.app/Contents/MacOS/Archi model.exchange.xml
#
# Archi settings for this run go to a temporary folder, not your normal Archi workspace.
set -eu
ARCHI="${1:?path to the Archi executable (macOS: Archi.app/Contents/MacOS/Archi)}"
FILE="${2:?.archimate or exchange .xml file to check}"
WORK="$(mktemp -d)"
OUT="$WORK/checked.archimate"
case "$FILE" in
  *.archimate) OPEN="--loadModel" ;;
  *) OPEN="--xmlexchange.import" ;;
esac
"$ARCHI" -application com.archimatetool.commandline.app -consoleLog -nosplash \
  -data "$WORK/workspace" -configuration "$WORK/configuration" \
  "$OPEN" "$FILE" --saveModel "$OUT"
if [ -s "$OUT" ]; then
  echo "Archi opened $FILE: $(grep -c '<element ' "$OUT") elements, relationships and views, $(grep -c 'ArchimateDiagramModel' "$OUT") views."
  echo "Saved model: $OUT"
else
  echo "Archi did not save a model; see the messages above." >&2
  exit 1
fi
