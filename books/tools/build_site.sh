#!/bin/sh
# books/books.json 을 고친 뒤 아래 셋을 한 번에 다시 만든다.
#   1) books/index.html 안의 검색엔진용 정적 목록 (build_static_list.py)
#   2) 책별 개별 정적 페이지 books/<id>/index.html (build_pages.py --prune)
#   3) sitemap.xml (tools/build_sitemap.py)
# 사용: work/domain_main/books/tools/build_site.sh
set -e
DOMAIN="$(cd "$(dirname "$0")/../.." && pwd)"
python3 "$DOMAIN/books/tools/build_static_list.py"
python3 "$DOMAIN/books/tools/build_pages.py" --prune
python3 "$DOMAIN/tools/build_sitemap.py" "$@"
