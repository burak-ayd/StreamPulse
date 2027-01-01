package expo.modules.streamproxy

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Playlist çevirisi: segment/varyant URI'leri, KEY/MAP öznitelikleri, göreli yollar. */
class M3u8RewriterTest {

  private val port = 47800
  private val h = "eyJSZWZlcmVyIjoiaHR0cHM6Ly9zaXRlLmV4YW1wbGUvd2F0Y2gifQ"
  private val base = "https://cdn.example.com/vod/ep1/playlist.m3u8"

  /** Vekil URL'sindeki `u` parametresini çözüp hedefi döner (bağımsız doğrulama). */
  private fun targetOf(proxyUrl: String): String {
    val u = proxyUrl.substringAfter("/p?").split("&").first { it.startsWith("u=") }.substring(2)
    return ProxyCodec.b64urlDecodeText(u)!!
  }

  private fun uriAttrOf(line: String): String =
    Regex("URI=\"([^\"]+)\"").find(line)!!.groupValues[1]

  @Test
  fun proxyUrlCarriesPortAndBase64UrlTarget() {
    assertEquals(
      "http://127.0.0.1:47800/p?u=aHR0cHM6Ly9hLmIvYw",
      M3u8Rewriter.proxyUrl(port, "https://a.b/c", null),
    )
    assertEquals(
      "http://127.0.0.1:47800/p?u=aHR0cHM6Ly9hLmIvYw&h=$h",
      M3u8Rewriter.proxyUrl(port, "https://a.b/c", h),
    )
    assertEquals("https://a.b/c", targetOf(M3u8Rewriter.proxyUrl(port, "https://a.b/c", null)))
  }

  @Test
  fun rewritesMediaPlaylistSegments() {
    val playlist = listOf(
      "#EXTM3U",
      "#EXT-X-VERSION:3",
      "#EXT-X-TARGETDURATION:6",
      "#EXTINF:6.0,",
      "seg-1.ts",
      "#EXTINF:6.0,",
      "seg-2.ts",
      "#EXT-X-ENDLIST",
    ).joinToString("\n")

    val res = M3u8Rewriter.rewrite(playlist, base, port, h)

    assertFalse(res.isMaster)
    assertEquals(
      listOf("https://cdn.example.com/vod/ep1/seg-1.ts", "https://cdn.example.com/vod/ep1/seg-2.ts"),
      res.uris,
    )
    val lines = res.text.split("\n")
    assertEquals("#EXTM3U", lines[0])
    assertEquals("#EXTINF:6.0,", lines[3])
    assertTrue(lines[4].startsWith("http://127.0.0.1:47800/p?u="))
    assertTrue(lines[4].endsWith("&h=$h"))
    assertEquals("https://cdn.example.com/vod/ep1/seg-1.ts", targetOf(lines[4]))
    assertEquals("https://cdn.example.com/vod/ep1/seg-2.ts", targetOf(lines[6]))
    assertEquals("#EXT-X-ENDLIST", lines[7])
  }

  @Test
  fun rewritesMasterPlaylistVariantUris() {
    val playlist = listOf(
      "#EXTM3U",
      "#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360",
      "360/index.m3u8",
      "#EXT-X-STREAM-INF:BANDWIDTH=2400000,RESOLUTION=1280x720",
      "https://other.example/720/index.m3u8?t=1",
    ).joinToString("\n")

    val res = M3u8Rewriter.rewrite(playlist, base, port, null)

    assertTrue(res.isMaster)
    assertEquals(
      listOf(
        "https://cdn.example.com/vod/ep1/360/index.m3u8",
        "https://other.example/720/index.m3u8?t=1",
      ),
      res.uris,
    )
    val lines = res.text.split("\n")
    // EXT-X-STREAM-INF satırı aynen kalır.
    assertEquals("#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360", lines[1])
    assertEquals("https://cdn.example.com/vod/ep1/360/index.m3u8", targetOf(lines[2]))
    assertEquals("https://other.example/720/index.m3u8?t=1", targetOf(lines[4]))
    // h verilmediyse &h eklenmez.
    assertFalse(lines[2].contains("&h="))
  }

  @Test
  fun rewritesKeyAndMapUriWhileKeepingOtherAttributes() {
    val playlist = listOf(
      "#EXTM3U",
      "#EXT-X-KEY:METHOD=AES-128,URI=\"../keys/k1.bin\",IV=0x1234",
      "#EXT-X-MAP:URI=\"init.mp4\",BYTERANGE=\"720@0\"",
      "#EXTINF:4.0,",
      "seg-3.m4s",
    ).joinToString("\n")

    val res = M3u8Rewriter.rewrite(playlist, base, port, h)
    val lines = res.text.split("\n")

    val keyLine = lines[1]
    assertTrue(keyLine.startsWith("#EXT-X-KEY:METHOD=AES-128,URI=\""))
    assertTrue(keyLine.endsWith("\",IV=0x1234"))
    val keyUrl = uriAttrOf(keyLine)
    assertTrue(keyUrl.endsWith("&h=$h"))
    assertEquals("https://cdn.example.com/vod/keys/k1.bin", targetOf(keyUrl))

    val mapLine = lines[2]
    assertTrue(mapLine.startsWith("#EXT-X-MAP:URI=\""))
    assertTrue(mapLine.endsWith("\",BYTERANGE=\"720@0\""))
    assertEquals("https://cdn.example.com/vod/ep1/init.mp4", targetOf(uriAttrOf(mapLine)))
    // MAP sonrası segment de çevrilir.
    assertEquals("https://cdn.example.com/vod/ep1/seg-3.m4s", targetOf(lines[4]))
  }

  @Test
  fun rewritesMediaRenditionUriAndKeepsNonHttpUris() {
    val playlist = listOf(
      "#EXTM3U",
      "#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a1\",NAME=\"Türkçe\",URI=\"audio/tr.m3u8\"",
      "#EXT-X-KEY:METHOD=SAMPLE-AES,URI=\"skd://key-id\"",
      "",
      "#EXTINF:4.0,",
      "seg.ts",
    ).joinToString("\n")

    val res = M3u8Rewriter.rewrite(playlist, base, port, null)
    val lines = res.text.split("\n")

    val mediaLine = lines[1]
    assertTrue(mediaLine.contains("GROUP-ID=\"a1\",NAME=\"Türkçe\""))
    assertEquals("https://cdn.example.com/vod/ep1/audio/tr.m3u8", targetOf(uriAttrOf(mediaLine)))
    // http(s) dışı şema vekile alınmaz, satır aynen kalır.
    assertEquals("#EXT-X-KEY:METHOD=SAMPLE-AES,URI=\"skd://key-id\"", lines[2])
    // Boş satır korunur.
    assertEquals("", lines[3])
    assertEquals("https://cdn.example.com/vod/ep1/seg.ts", targetOf(lines[5]))
  }

  @Test
  fun resolveUriHandlesRelativeAbsoluteAndSpecialSchemes() {
    assertEquals("https://cdn.example.com/vod/ep1/seg.ts", M3u8Rewriter.resolveUri(base, "seg.ts"))
    assertEquals("https://cdn.example.com/root/seg.ts", M3u8Rewriter.resolveUri(base, "/root/seg.ts"))
    assertEquals("https://cdn.example.com/vod/seg.ts", M3u8Rewriter.resolveUri(base, "../seg.ts"))
    assertEquals("https://cdn.example.com/vod/ep1/seg.ts?x=1", M3u8Rewriter.resolveUri(base, "seg.ts?x=1"))
    assertEquals("https://h.example/x.ts?sig=1", M3u8Rewriter.resolveUri(base, "https://h.example/x.ts?sig=1"))
    assertEquals("https://h.example/x.ts", M3u8Rewriter.resolveUri(base, "//h.example/x.ts"))
    assertNull(M3u8Rewriter.resolveUri(base, "data:text/plain;base64,AAAA"))
    assertNull(M3u8Rewriter.resolveUri(base, "   "))
  }
}
