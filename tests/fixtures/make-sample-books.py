#!/usr/bin/env python3
"""Generate the sample books used by the reader tests.

Outputs (in this directory):
  sample-fa-stored.epub   - two chapters (Persian RTL + English), PNG image,
                            ZIP_STORED entries
  sample-fa-deflated.epub - same book, ZIP_DEFLATED entries (mimetype stored,
                            as the EPUB spec requires)
  sample.txt              - plain Persian text with blank-line paragraphs
  corrupt.epub            - random bytes with an .epub name (not a zip at all)
"""
import os
import struct
import zipfile
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))


def make_png(width=12, height=9):
    """Minimal valid RGB PNG (solid red)."""
    def chunk(typ, data):
        c = struct.pack(">I", len(data)) + typ + data
        c += struct.pack(">I", zlib.crc32(typ + data) & 0xFFFFFFFF)
        return c

    sig = b"\x89PNG\r\n\x1a\n"
    ihdr = chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
    raw = b""
    for _ in range(height):
        raw += b"\x00" + b"\xff\x00\x00" * width
    idat = chunk(b"IDAT", zlib.compress(raw))
    iend = chunk(b"IEND", b"")
    return sig + ihdr + idat + iend


CONTAINER = """<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
"""

OPF = """<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="bookid" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">urn:uuid:minimal-book-reader-sample</dc:identifier>
    <dc:title>کتاب آزمایشی</dc:title>
    <dc:creator>نویسندهٔ آزمایشی</dc:creator>
    <dc:language>fa</dc:language>
  </metadata>
  <manifest>
    <item id="ch1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>
    <item id="pic" href="images/pic.png" media-type="image/png"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
  </manifest>
  <spine page-progression-direction="rtl" toc="ncx">
    <itemref idref="ch1"/>
    <itemref idref="ch2"/>
  </spine>
</package>
"""

NCX = """<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head></head>
  <docTitle><text>کتاب آزمایشی</text></docTitle>
  <navMap>
    <navPoint id="np1" playOrder="1">
      <navLabel><text>آغاز داستان</text></navLabel>
      <content src="text/ch1.xhtml"/>
    </navPoint>
    <navPoint id="np2" playOrder="2">
      <navLabel><text>The Journey</text></navLabel>
      <content src="text/ch2.xhtml"/>
    </navPoint>
  </navMap>
</ncx>
"""

_FA_PARAS = [
    "در روزگاران دور، در شهری کوچک میان کوه و دریا، کتابفروشی پیری زندگی می‌کرد که همهٔ اهل محل او را می‌شناختند.",
    "هر بامداد، پیش از آنکه آفتاب بر بام‌ها بتابد، او درِ دکان چوبی‌اش را می‌گشود و بوی کاغذ و چای در کوچه می‌پیچید.",
    "مردم می‌گفتند در قفسه‌های او کتابی هست که هر کس بخواندش، راه خانه‌اش را دیگر گم نمی‌کند.",
    "یک روز پسری جوان از راه رسید و سراغ همان کتاب افسانه‌ای را گرفت. پیرمرد لبخندی زد و گفت: کتاب‌ها راه را نشان نمی‌دهند، شجاعت رفتن می‌دهند.",
    "پسر کتاب را گشود و نخستین سطرش این بود: سفر از همان جایی آغاز می‌شود که ایستاده‌ای.",
    "او تا غروب در دکان ماند و صفحه‌ها را یکی پس از دیگری ورق زد، بی‌آنکه گذر زمان را حس کند.",
    "وقتی بیرون آمد، شهر همان شهر بود و کوچه همان کوچه؛ اما چیزی در نگاه او عوض شده بود.",
    "از آن روز به بعد، هر مسافری که به شهر می‌رسید، نخست سراغ کتابفروشی پیر را می‌گرفت.",
]

CH1 = """<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="fa" lang="fa" dir="rtl">
<head><title>آغاز داستان</title></head>
<body>
<h1>فصل یکم</h1>
""" + "\n".join("<p>%s</p>" % p for p in _FA_PARAS) + """
<p><img src="../images/pic.png" alt="تصویر نمونه"/></p>
<p>در پایان آن روز، پسر کتاب را بست و به آسمان نگاه کرد؛ ستاره‌ها یکی‌یکی روشن می‌شدند.</p>
</body>
</html>
"""

_EN_PARAS = [
    "The Journey Begins in a small town between the mountains and the sea, where an old bookseller opened his wooden shop before sunrise every single morning.",
    "People in the town used to say that on his shelves there was a book which, once read, would keep any traveller from ever losing the way home again.",
    "One morning a young stranger arrived and asked for that very book, half laughing, half believing the story he had heard on the road.",
    "The old man smiled and said that books do not show the road to anyone; they only lend the courage to walk it.",
    "The first line of the book read: every journey begins exactly where you are standing now.",
    "The young man stayed in the shop until dusk, turning page after page, not noticing how the hours slipped away.",
    "When he finally stepped outside, the town was the same town and the street was the same street, yet something in his eyes had changed.",
    "From that day on, every traveller who reached the town asked first for the old bookseller and his famous shelves.",
    "Years later, the young man returned with a notebook of his own, full of roads he had walked and harbours he had seen.",
    "He placed the notebook on the counter and said: now it is my turn to lend courage to someone else.",
    "The old bookseller took the notebook, weighed it in his hands like a stone from a river, and nodded slowly.",
    "And so the shelf gained one more book, and the town gained one more story to tell on winter nights.",
    "Travellers still come and go, and the little shop still opens before sunrise, smelling of paper and tea.",
    "If you ever pass that way, ask for the book that begins where you stand; the old man will know which one you mean.",
]

CH2 = """<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="en" lang="en">
<head><title>The Journey</title></head>
<body>
<h1>The Journey Begins</h1>
""" + "\n".join("<p>%s</p>" % p for p in _EN_PARAS) + """
</body>
</html>
"""

TXT = """کتاب آزمایشی متنی

این یک متن سادهٔ فارسی است که برای آزمودن کتابخوان مینیمال ساخته شده است. هر بند با یک خط خالی از بند بعدی جدا می‌شود.

بند دوم داستان ماست: مسافری خسته از راهی دور به شهری کوچک رسید و دنبال جایی برای استراحت گشت.

بند سوم: اهل شهر او را به کتابفروشی پیر راهنمایی کردند، جایی که بوی کاغذ و چای می‌داد و همیشه باز بود.

و بند پایانی: مسافر کتابی برداشت، نشست و خواند؛ و وقتی سر بلند کرد، غروب شده بود و چراغ‌های شهر یکی‌یکی روشن می‌شدند.
"""


def build_epub(path, compression):
    with zipfile.ZipFile(path, "w") as z:
        # mimetype must be first and stored, per the EPUB spec
        z.writestr(zipfile.ZipInfo("mimetype"), "application/epub+zip",
                   compress_type=zipfile.ZIP_STORED)
        z.writestr("META-INF/container.xml", CONTAINER, compress_type=compression)
        z.writestr("OEBPS/content.opf", OPF, compress_type=compression)
        z.writestr("OEBPS/toc.ncx", NCX, compress_type=compression)
        z.writestr("OEBPS/text/ch1.xhtml", CH1, compress_type=compression)
        z.writestr("OEBPS/text/ch2.xhtml", CH2, compress_type=compression)
        z.writestr("OEBPS/images/pic.png", make_png(), compress_type=compression)


def main():
    build_epub(os.path.join(HERE, "sample-fa-stored.epub"), zipfile.ZIP_STORED)
    build_epub(os.path.join(HERE, "sample-fa-deflated.epub"), zipfile.ZIP_DEFLATED)
    with open(os.path.join(HERE, "sample.txt"), "w", encoding="utf-8") as f:
        f.write(TXT)
    with open(os.path.join(HERE, "corrupt.epub"), "wb") as f:
        f.write(os.urandom(2048))
    print("fixtures written to", HERE)


if __name__ == "__main__":
    main()
