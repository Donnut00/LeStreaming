#!/bin/sh
set -eu
umask 077
export LC_ALL=C
name="/backups/lestreaming-$(date -u +%Y%m%dT%H%M%SZ).dump"
tmp=$(mktemp /backups/.lestreaming.XXXXXX)
trap 'rm -f "$tmp"' EXIT
pg_dump --no-password --format=custom --file="$tmp"
mv "$tmp" "$name"
set -- /backups/lestreaming-????????T??????Z.dump
while [ "$#" -gt 7 ]; do
  rm -- "$1"
  shift
done
