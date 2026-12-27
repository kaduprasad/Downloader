package expo.modules.youtubemedia

import android.annotation.SuppressLint
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.InAppMp4Muxer
import androidx.media3.transformer.Transformer
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import org.json.JSONTokener
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean

@UnstableApi
class YouTubeMediaModule : Module() {
  private val handler = Handler(Looper.getMainLooper())
  private val evaluations = mutableMapOf<WebView, Promise>()
  private var transformer: Transformer? = null
  private var mergePromise: Promise? = null
  private val destroyed = AtomicBoolean(false)
  private val connections = ConcurrentHashMap<String, HttpURLConnection>()

  override fun definition() = ModuleDefinition {
    Name("YouTubeMedia")
    Events("onDownloadProgress")

    AsyncFunction("evaluate") { script: String, promise: Promise ->
      evaluate(script, promise)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("download") { url: String, uri: String, expectedBytes: Double, promise: Promise ->
      try {
        download(url, uri, expectedBytes)
        promise.resolve()
      } catch (error: Exception) {
        promise.reject("ERR_YOUTUBE_DOWNLOAD", "YouTube download failed: ${error.message}", error)
      }
    }

    AsyncFunction("merge") { videoUri: String, audioUri: String, outputUri: String, promise: Promise ->
      merge(videoUri, audioUri, outputUri, promise)
    }.runOnQueue(Queues.MAIN)

    OnDestroy {
      destroyed.set(true)
      connections.values.forEach { it.disconnect() }
      handler.post {
        transformer?.cancel()
        transformer = null
        mergePromise?.reject("ERR_YOUTUBE_CANCELLED", "Audio/video merging was interrupted.", null)
        mergePromise = null
        evaluations.toMap().forEach { (webView, promise) ->
          evaluations.remove(webView)
          webView.destroy()
          promise.reject("ERR_YOUTUBE_CANCELLED", "YouTube URL resolution was interrupted.", null)
        }
      }
    }
  }

  @SuppressLint("SetJavaScriptEnabled")
  private fun evaluate(script: String, promise: Promise) {
    val context = appContext.reactContext
    if (context == null) {
      promise.reject("ERR_YOUTUBE_CONTEXT", "Android context is unavailable.", null)
      return
    }
    val webView = WebView(context)
    evaluations[webView] = promise
    // Keep YouTube's decipher script isolated from app data, cookies, and the network.
    webView.settings.apply {
      javaScriptEnabled = true
      allowFileAccess = false
      allowContentAccess = false
      blockNetworkLoads = true
      domStorageEnabled = false
    }
    val timeout = Runnable {
      if (evaluations.remove(webView) != null) {
        webView.destroy()
        promise.reject("ERR_YOUTUBE_TIMEOUT", "YouTube URL resolution timed out.", null)
      }
    }
    handler.postDelayed(timeout, 30_000)
    webView.webViewClient = object : WebViewClient() {
      override fun onPageFinished(view: WebView, url: String) {
        view.evaluateJavascript(
          """(function() {
            try { return JSON.stringify({ result: (new Function(${JSONObject.quote(script)}))() }); }
            catch (error) { return JSON.stringify({ error: String(error) }); }
          })()"""
        ) { value ->
          if (evaluations.remove(webView) == null) return@evaluateJavascript
          handler.removeCallbacks(timeout)
          webView.destroy()
          try {
            val response = JSONObject(JSONTokener(value).nextValue() as String)
            if (response.has("error")) {
              promise.reject("ERR_YOUTUBE_DECIPHER", response.getString("error"), null)
            } else {
              promise.resolve(response.getJSONObject("result").toString())
            }
          } catch (error: Exception) {
            promise.reject("ERR_YOUTUBE_DECIPHER", "YouTube returned an invalid decipher result.", error)
          }
        }
      }
    }
    webView.loadDataWithBaseURL(
      null,
      "<html><head><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-eval' 'unsafe-inline'\"></head></html>",
      "text/html",
      "UTF-8",
      null
    )
  }

  private fun cacheFile(uri: String): File {
    val parsed = Uri.parse(uri)
    require(parsed.scheme == "file") { "Expected a local cache file." }
    val file = File(requireNotNull(parsed.path)).canonicalFile
    val cache = requireNotNull(appContext.reactContext).cacheDir.canonicalFile
    require(file.path.startsWith(cache.path + File.separator)) { "File must be inside the app cache." }
    return file
  }

  private fun download(url: String, uri: String, expectedBytes: Double) {
    require(expectedBytes.isFinite() && expectedBytes > 0 && expectedBytes < Long.MAX_VALUE &&
      expectedBytes == expectedBytes.toLong().toDouble()) { "YouTube did not provide a valid stream size." }
    val source = URL(url)
    require(source.protocol == "https" && source.host.endsWith(".googlevideo.com")) {
      "Expected a secure YouTube media URL."
    }
    val file = cacheFile(uri)
    require(!file.exists()) { "Download cache file already exists." }
    val total = expectedBytes.toLong()
    val buffer = ByteArray(64 * 1024)
    var written = 0L
    var lastProgress = 0L
    FileOutputStream(file).use { output ->
      while (written < total) {
        check(!destroyed.get()) { "Download was interrupted." }
        // Large full-file requests may return 403; bounded ranges also detect truncated responses.
        val end = minOf(written + 8L * 1024 * 1024 - 1, total - 1)
        val connection = source.openConnection() as HttpURLConnection
        connections[uri] = connection
        try {
          connection.connectTimeout = 15_000
          connection.readTimeout = 30_000
          connection.instanceFollowRedirects = false
          connection.setRequestProperty("Range", "bytes=$written-$end")
          connection.setRequestProperty("Accept-Encoding", "identity")
          val status = connection.responseCode
          val expectedRange = "bytes $written-$end/$total"
          require(
            (status == 206 && connection.getHeaderField("Content-Range") == expectedRange) ||
              (status == 200 && written == 0L && end == total - 1)
          ) { "HTTP $status or an invalid byte range. The video may be restricted or the link may have expired." }
          val chunkBytes = end - written + 1
          var received = 0L
          connection.inputStream.use { input ->
            while (true) {
              check(!destroyed.get()) { "Download was interrupted." }
              val count = input.read(buffer)
              if (count == -1) break
              received += count
              require(received <= chunkBytes) { "YouTube returned more data than requested." }
              output.write(buffer, 0, count)
              written += count
              val now = android.os.SystemClock.elapsedRealtime()
              if (now - lastProgress >= 250 || written == total) {
                sendEvent("onDownloadProgress", mapOf(
                  "uri" to uri,
                  "bytesWritten" to written.toDouble(),
                  "totalBytes" to total.toDouble()
                ))
                lastProgress = now
              }
            }
          }
          require(received == chunkBytes) { "YouTube returned an incomplete stream. Please try again." }
        } finally {
          connections.remove(uri)
          connection.disconnect()
        }
      }
    }
    require(file.length() == total) { "Downloaded stream size does not match the requested video." }
  }

  private fun merge(videoUri: String, audioUri: String, outputUri: String, promise: Promise) {
    if (transformer != null) {
      promise.reject("ERR_YOUTUBE_BUSY", "Another audio/video merge is already running.", null)
      return
    }
    try {
      val context = requireNotNull(appContext.reactContext)
      val video = cacheFile(videoUri)
      val audio = cacheFile(audioUri)
      val output = cacheFile(outputUri)
      require(video.isFile && audio.isFile && !output.exists()) { "Invalid audio/video merge files." }
      val videoItem = EditedMediaItem.Builder(MediaItem.fromUri(Uri.fromFile(video)))
        .setRemoveAudio(true).build()
      val audioItem = EditedMediaItem.Builder(MediaItem.fromUri(Uri.fromFile(audio)))
        .setRemoveVideo(true).build()
      val composition = Composition.Builder(
        EditedMediaItemSequence.Builder(videoItem).build(),
        EditedMediaItemSequence.Builder(audioItem).build()
      ).setTransmuxVideo(true).setTransmuxAudio(true).build()
      val export = Transformer.Builder(context)
        .setMuxerFactory(InAppMp4Muxer.Factory())
        .addListener(object : Transformer.Listener {
          override fun onCompleted(composition: Composition, result: ExportResult) {
            transformer = null
            mergePromise = null
            if (result.videoConversionProcess != ExportResult.CONVERSION_PROCESS_TRANSMUXED ||
              result.audioConversionProcess != ExportResult.CONVERSION_PROCESS_TRANSMUXED) {
              promise.reject("ERR_YOUTUBE_QUALITY", "Cannot combine these streams without re-encoding. No lower-quality file was saved.", null)
            } else {
              promise.resolve()
            }
          }

          override fun onError(composition: Composition, result: ExportResult, error: ExportException) {
            transformer = null
            mergePromise = null
            promise.reject("ERR_YOUTUBE_MERGE", "Could not combine the highest-quality video and audio: ${error.message}", error)
          }
        }).build()
      transformer = export
      mergePromise = promise
      export.start(composition, output.path)
    } catch (error: Exception) {
      transformer?.cancel()
      transformer = null
      mergePromise = null
      promise.reject("ERR_YOUTUBE_MERGE", "Could not prepare audio/video merging: ${error.message}", error)
    }
  }
}
