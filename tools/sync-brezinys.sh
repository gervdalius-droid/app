#!/bin/sh
# Brėžiniai (/brezinys/) is the Offer app without prices: the same files, the mode is chosen by the address.
# workshop-cloud.js picks the access by the address: /brezinys/ asks for the area "brezinys" (managers + the engineer), the rest for "offers".
# Copy the app's files into it after every change:  sh tools/sync-brezinys.sh [offer|offer-test]   (default: offer)
set -e
cd "$(dirname "$0")/.."
SRC="${1:-offer}"
mkdir -p brezinys
for f in "$SRC"/*.js "$SRC"/index.html; do cp "$f" brezinys/; done
sed -i 's#<title>[^<]*</title>#<title>Brėžiniai · Dėdės Baldai</title>#' brezinys/index.html
echo "brezinys <- $SRC: $(ls brezinys | wc -l) files"
