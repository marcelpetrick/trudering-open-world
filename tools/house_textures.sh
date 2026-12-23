#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Makes the house images in web/public/textures/houses/ from the Poly Haven originals (docs/assets.md).
# Usage: tools/house_textures.sh <folder with the *_1k.jpg originals> <target folder>
set -euo pipefail
even=()
level=()
src="$1"
out="$2"
mkdir -p "$out"
# colour <name> <file> <pixels> <blur> <contrast> <saturation %> <quality> [magick options]
# Brightness and tint relative to the surroundings; the mean becomes linear 0.35.
colour() {
  local name=$1 file=$2 px=$3 blur=$4 pow=$5 sat=$6 q=$7
  shift 7
  local back
  back="$(magick -precision 9 xc: -format "%[fx:0.35^(1-$pow)]" info:)"
  magick "$src/${file}_diff_1k.jpg" "$@" -colorspace RGB -resize "${px}x${px}!" \
    \( +clone -virtual-pixel tile -blur "0x$blur" -evaluate divide 0.35 \) -compose DivideSrc -composite \
    -evaluate pow "$pow" -evaluate multiply "$back" "${even[@]}" -colorspace sRGB -modulate "100,$sat" \
    -strip -define webp:method=6 -quality "$q" "$out/$name.webp"
}
normal() {
  local name=$1 file=$2 px=$3 q=$4
  shift 4
  # A flat wall must point straight out: move the mean of red and green to the middle.
  local r g
  # shellcheck disable=SC2312 # a missing picture stops the next command
  read -r r g < <(magick "$src/${file}_nor_gl_1k.jpg" -format "%[fx:50-100*mean.r] %[fx:50-100*mean.g]\n" info:)
  magick "$src/${file}_nor_gl_1k.jpg" "$@" -resize "${px}x${px}!" \
    "${level[@]}" -channel R -evaluate add "$r%" -channel G -evaluate add "$g%" +channel -strip \
    -define webp:method=6 -define webp:use-sharp-yuv=1 -quality "$q" "$out/$name-normal.webp"
}
# The picture of the rough plaster does not repeat upwards: blend its edges into a shifted copy,
# then stack it four times.
magick -size 1024x256 gradient: -function Polynomial "-4,4,0" -level 15%,70% "$out/blend.png"
strip=(-write mpr:s "(" mpr:s -roll +391+128 ")" +swap "$out/blend.png" -composite
  -write mpr:t +delete -size 1024x1024 tile:mpr:t)
# Plaster has no direction: give every row and every column the same mean, else bands show.
even=("(" +clone -scale "1x512!" -scale "512x512!" -evaluate divide 0.35 ")" -compose DivideSrc -composite
  "(" +clone -scale "512x1!" -scale "512x512!" -evaluate divide 0.35 ")" -compose DivideSrc -composite)
# shellcheck disable=SC2054 # the commas belong to the options of ImageMagick
level=(-channel RG "(" +clone -scale "1x512!" -scale "512x512!" ")" -compose Mathematics
  -define compose:args=0,-1,1,0.5 -composite "(" +clone -scale "512x1!" -scale "512x512!" ")"
  -compose Mathematics -define compose:args=0,-1,1,0.5 -composite +channel)
colour plaster-smooth beige_wall_001 512 40 4 100 85 -colorspace Gray
normal plaster-smooth beige_wall_001 512 90
colour plaster-rough beige_wall_002 512 8 3 100 85 -colorspace Gray "${strip[@]}"
normal plaster-rough beige_wall_002 512 85 "${strip[@]}"
even=()
level=()
colour brick red_bricks_04 512 40 1 28 82
normal brick red_bricks_04 512 85
colour clinker factory_brick 512 40 1 60 82
normal clinker factory_brick 512 85
colour wood brown_planks_05 512 80 1 80 85
normal wood brown_planks_05 512 85
colour plinth plaster_grey_04 512 60 1 50 82
normal plinth plaster_grey_04 512 85
colour roof-tiles grey_roof_01 1024 40 1 100 80 -colorspace Gray
normal roof-tiles grey_roof_01 1024 80
rm "$out/blend.png"
