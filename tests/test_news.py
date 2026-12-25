from io import BytesIO
from unittest import TestCase
from unittest.mock import patch

import serve


class NewsTests(TestCase):
    def test_only_matching_links_and_plain_text(self):
        def item(link, title):
            return f"""<item><title>{title}</title><link>{link}</link>
                <pubDate>Fri, 18 Dec 2026 08:38:39 +0000</pubDate>
                <description><![CDATA[<p>Update 1</p>]]></description></item>"""

        rss = "<rss><channel>" + "".join([
            item("https://store.steampowered.com/news/app/12/view/1", "Patch"),
            item("https://store.steampowered.com/news/app/123/view/2", "Other"),
            item("javascript:alert(1)", "Vivid World"),
            item("https://news.google.com/rss/articles/1", "Vivid World: update"),
            item("https://news.google.com/rss/articles/2", "Another game"),
        ]) + "</channel></rss>"
        with patch.object(serve, "urlopen", side_effect=lambda *a, **kw: BytesIO(rss.encode())):
            steam = serve.headlines("feed", "Vivid World", 12)
            self.assertEqual([i["summary"] for i in steam], ["Update 1"])
            self.assertEqual([i["title"] for i in serve.headlines("feed", "Vivid World")],
                             ["Vivid World: update"])
