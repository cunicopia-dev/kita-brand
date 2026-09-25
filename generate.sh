#!/bin/bash
# kita-brand — one-shot brand asset renderer (skeleton)
# Generates PNG screenshots from HTML templates using Playwright.
#
# Usage: ./generate.sh [template-name]
#   Run without args to generate all assets
#   Run with template name (without .html) to generate a specific asset

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TEMPLATES_DIR="$SCRIPT_DIR/brand/templates"
OUTPUT_DIR="$SCRIPT_DIR/brand/output"

# Template registry: category|name|width|height[|pdf]
# This block is the SINGLE SOURCE OF TRUTH — generate.js (the Node renderer
# with {{copy}} injection) parses this same block so the two entry points
# can never drift. Add a template here, drop a matching .html in
# brand/templates/<category>/, and both renderers pick it up.
# A fifth field "pdf" prints the template to PDF instead of a PNG screenshot:
# width|height become the page size in CSS px (Letter = 816x1056,
# A4 = 794x1123) and the output is brand/output/<category>/<name>.pdf.
TEMPLATES=(
  # Banners (Twitter 1500x500, YouTube 2560x1440, LinkedIn 1584x396)
  "banners|twitter-banner|1500|500"
  "banners|youtube-banner|2560|1440"
  "banners|linkedin-banner|1584|396"

  # Thumbnails
  "thumbnails|youtube-thumbnail|1280|720"

  # Social
  "social|instagram-post|1080|1080"
  "social|instagram-story|1080|1920"
  "social|twitter-post|1200|675"
  "social|opengraph-default|1200|630"

  # Icons
  "icons|app-icon|1024|1024"

  # Deck masters
  "deck|slide-title|1920|1080"
  "deck|slide-body|1920|1080"

  # Documents (PDF): Letter one-pager
  "documents|one-pager|816|1056|pdf"
)

generate_asset() {
  local category=$1
  local name=$2
  local width=$3
  local height=$4
  local format=${5:-png}

  local template_file="$TEMPLATES_DIR/$category/$name.html"
  local output_file="$OUTPUT_DIR/$category/$name.$format"

  if [[ ! -f "$template_file" ]]; then
    echo "⚠️  Template not found: $category/$name.html"
    return 1
  fi

  mkdir -p "$(dirname "$output_file")"

  if [[ "$format" == "pdf" ]]; then
    echo "📄 Generating $name (${width}x${height}px page, PDF)..."
    # PDF rows get {{copy}} injection from shared/copy/default.json here too.
    node "$SCRIPT_DIR/render-pdf.js" "$template_file" "$SCRIPT_DIR/shared/copy/default.json" "$output_file" \
      --width="${width}px" --height="${height}px" --margin=0 > /dev/null
    echo "   ✓ Saved to brand/output/$category/$name.pdf"
    return 0
  fi
  echo "📸 Generating $name (${width}x${height} @2x)..."

  node -e "
    const { chromium } = require('playwright');
    (async () => {
      const browser = await chromium.launch();
      const context = await browser.newContext({
        viewport: { width: $width, height: $height },
        deviceScaleFactor: 2
      });
      const page = await context.newPage();
      await page.goto('file://$template_file');
      await page.waitForTimeout(500);   // let webfonts settle
      await page.screenshot({ path: '$output_file' });
      await browser.close();
    })();
  "

  echo "   ✓ Saved to brand/output/$category/$name.png"
}

main() {
  local target=$1
  if [[ -n "$target" ]]; then
    for entry in "${TEMPLATES[@]}"; do
      IFS='|' read -r category name width height format <<< "$entry"
      if [[ "$name" == "$target" ]]; then
        generate_asset "$category" "$name" "$width" "$height" "$format"
        exit 0
      fi
    done
    echo "❌ Unknown template: $target"
    exit 1
  fi
  for entry in "${TEMPLATES[@]}"; do
    IFS='|' read -r category name width height format <<< "$entry"
    generate_asset "$category" "$name" "$width" "$height" "$format"
  done
  echo "✅ All assets generated"
}

main "$@"
