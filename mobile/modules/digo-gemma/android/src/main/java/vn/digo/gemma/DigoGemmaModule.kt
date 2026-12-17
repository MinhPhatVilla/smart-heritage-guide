package vn.digo.gemma

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.SamplerConfig
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File

private const val MODEL = "gemma3-270m-it-q8.litertlm"
private val modelLock = Mutex()

class DigoGemmaModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext).applicationContext

  override fun definition() = ModuleDefinition {
    Name("DigoGemma")

    AsyncFunction<Boolean>("isInstalled") { ->
      File(context.noBackupFilesDir, MODEL).isFile
    }

    AsyncFunction("install") Coroutine { source: String ->
      withContext(Dispatchers.IO) {
        modelLock.withLock { importModel(context, Uri.parse(source)) }
      }
    }

    AsyncFunction("remove") Coroutine { ->
      withContext(Dispatchers.IO) {
        modelLock.withLock {
          val model = File(context.noBackupFilesDir, MODEL)
          check(!model.exists() || model.delete())
        }
      }
    }

    AsyncFunction("generate") Coroutine { prompt: String ->
      withContext(Dispatchers.Default) {
        modelLock.withLock {
          val ctx = context
          val model = File(ctx.noBackupFilesDir, MODEL)
          require(model.isFile && prompt.length in 1..4000)
          Engine(config(ctx, model)).use { engine ->
            engine.initialize()
            val settings = ConversationConfig(
              samplerConfig = SamplerConfig(topK = 5, topP = 0.9, temperature = 0.2),
              maxOutputToken = 160
            )
            engine.createConversation(settings).use { chat ->
              chat.sendMessage(prompt).toString()
            }
          }
        }
      }
    }
  }

  private fun config(ctx: Context, file: File) = EngineConfig(
    modelPath = file.absolutePath,
    backend = Backend.CPU(),
    maxNumTokens = 2048,
    cacheDir = ctx.cacheDir.absolutePath
  )

  private fun importModel(ctx: Context, uri: Uri) {
    require(uri.scheme == "content")
    val resolver = ctx.contentResolver
    val name = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
      if (it.moveToFirst()) it.getString(0) else null
    }
    require(name == MODEL)
    val dest = File(ctx.noBackupFilesDir, MODEL)
    val pending = File(ctx.noBackupFilesDir, "import-$MODEL")
    try {
      requireNotNull(resolver.openInputStream(uri)).use { input ->
        pending.outputStream().buffered().use { output ->
          val buffer = ByteArray(65536)
          var total = 0L
          while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            total += count
            require(total <= 305_000_000L)
            output.write(buffer, 0, count)
          }
          require(total >= 303_000_000L)
        }
      }
      // Validate the model before replacing a working installation.
      Engine(config(ctx, pending)).use { it.initialize() }
      check(pending.renameTo(dest))
    } finally {
      pending.delete()
    }
  }
}
