# Writes the small ZIM archives in this folder with the real libzim, for
# tests/library-zim.test.js. Run: pip install libzim && python3 make.py .
import sys, base64
from libzim.writer import Creator, Item, StringProvider, Hint, Compression

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")
class It(Item):
    def __init__(s, path, title, mime, body, front=True):
        super().__init__(); s.p, s.t, s.m, s.b, s.f = path, title, mime, body, front
    def get_path(s): return s.p
    def get_title(s): return s.t
    def get_mimetype(s): return s.m
    def get_contentprovider(s): return StringProvider(s.b)
    def get_hints(s): return {Hint.FRONT_ARTICLE: s.f, Hint.COMPRESS: True}

def make(out, comp, many):
    with Creator(out).config_indexing(False, "eng").config_compression(comp).config_clustersize(4096) as c:
        c.set_mainpath("Home")
        c.add_metadata("Title", "Test encyclopedia")
        c.add_metadata("Language", "eng")
        c.add_metadata("Description", "Pages for the orOS tests")
        c.add_metadata("Creator", "orOS tests")
        c.add_item(It("Home", "Home", "text/html", '<html><head><link rel="stylesheet" href="_assets_/s.css"><script>alert(1)</script></head><body><h1>Welcome</h1><p><a href="Caf%C3%A9">Café</a> <a href="Athens#History">Athens</a> <a href="https://example.org/x">out</a> <img src="_assets_/dot.png" onerror="x()"></p></body></html>'))
        c.add_item(It("Café", "Café", "text/html", "<html><body><p>Coffee house.</p></body></html>"))
        c.add_item(It("Athens", "Athens", "text/html", '<html><body><h2 id="History">History</h2><p>' + ("Old city. " * 3000) + "</p></body></html>"))
        c.add_item(It("Athina", "Athina", "text/html", "<p>x</p>"))
        c.add_item(It("Αθήνα", "Αθήνα", "text/html", "<html><body><p>Πρωτεύουσα.</p></body></html>"))
        c.add_item(It("_assets_/s.css", "", "text/css", "h1{color:red} body{background:url(dot.png)}", False))
        c.add_item(It("_assets_/dot.png", "", "image/png", PNG, False))
        c.add_redirection("Athens_(city)", "Athens (city)", "Athens", {Hint.FRONT_ARTICLE: True})
        for i in range(many):
            c.add_item(It("Page_%04d" % i, "Page %04d" % i, "text/html", "<p>page %d %s</p>" % (i, "lorem " * 50)))

make(sys.argv[1] + "/small-zstd.zim", Compression.zstd, 300)
make(sys.argv[1] + "/small-none.zim", Compression.none, 20)
