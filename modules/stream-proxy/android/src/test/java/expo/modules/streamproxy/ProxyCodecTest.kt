package expo.modules.streamproxy

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** base64url + başlık JSON'u + izinli başlık süzgeci. */
class ProxyCodecTest {

  @Test
  fun base64urlRoundTripsAsciiAndNonAscii() {
    val original = "https://cdn.example.com/türkçe/ä.mp4?x=1"
    val encoded = ProxyCodec.b64urlEncodeText(original)
    // Dolgu yok, URL'de kaçış gerektiren karakter yok.
    assertTrue(!encoded.contains("=") && !encoded.contains("+") && !encoded.contains("/"))
    assertEquals(original, ProxyCodec.b64urlDecodeText(encoded))
    // Bilinen değer (Node Buffer('https://a.b/c').toString('base64url') ile aynı).
    assertEquals("aHR0cHM6Ly9hLmIvYw", ProxyCodec.b64urlEncodeText("https://a.b/c"))
  }

  @Test
  fun base64urlDecodeRejectsInvalidInput() {
    // Uzunluk mod 4 == 1 ve geçersiz karakter → null (istek çökmesin).
    assertNull(ProxyCodec.b64urlDecode("a"))
    assertNull(ProxyCodec.b64urlDecode("aHR0cH*"))
    assertEquals("", ProxyCodec.b64urlDecodeText("") ?: "")
  }

  @Test
  fun headersFromParamKeepsOnlyAllowedHeaders() {
    val json = "{\"Referer\":\"https://site.example/watch\",\"User-Agent\":\"SP/1.0\"," +
      "\"Cookie\":\"a=1; b=2\",\"Origin\":\"https://site.example\"," +
      "\"Host\":\"evil.example\",\"Range\":\"bytes=0-\",\"X-Extra\":\"1\"}"
    val headers = ProxyCodec.headersFromParam(ProxyCodec.b64urlEncodeText(json))
    assertEquals(
      mapOf(
        "Referer" to "https://site.example/watch",
        "User-Agent" to "SP/1.0",
        "Cookie" to "a=1; b=2",
        "Origin" to "https://site.example",
      ),
      headers,
    )
  }

  @Test
  fun headerJsonKeepsCaseInsensitiveNamesAndEscapes() {
    val json = "{\"user-agent\":\"İzle/1.0 \\\"beta\\\"\",\"accept-language\":\"tr-TR,tr;q=0.9\"}"
    val headers = ProxyCodec.parseHeaders(json)
    assertEquals("İzle/1.0 \"beta\"", headers["User-Agent"])
    assertEquals("tr-TR,tr;q=0.9", headers["Accept-Language"])
    assertEquals(2, headers.size)
  }

  @Test
  fun headersFromParamToleratesMissingOrBrokenInput() {
    assertEquals(emptyMap<String, String>(), ProxyCodec.headersFromParam(null))
    assertEquals(emptyMap<String, String>(), ProxyCodec.headersFromParam(""))
    assertEquals(emptyMap<String, String>(), ProxyCodec.headersFromParam("!!!"))
    assertEquals(emptyMap<String, String>(), ProxyCodec.parseHeaders("bozuk"))
    assertEquals(emptyMap<String, String>(), ProxyCodec.parseHeaders(null))
  }

  @Test
  fun canonicalHeaderIsCaseInsensitive() {
    assertEquals("User-Agent", ProxyCodec.canonicalHeader("user-agent"))
    assertEquals("Referer", ProxyCodec.canonicalHeader("REFERER"))
    assertNull(ProxyCodec.canonicalHeader("Host"))
  }
}
