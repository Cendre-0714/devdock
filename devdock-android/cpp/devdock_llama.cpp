// DevDock 本地推理 JNI：llama.cpp 加载 Ornith-1.5-9B GGUF，流式 token 回调 Java。
#include <jni.h>
#include <string>
#include <vector>
#include <atomic>
#include "llama.h"

struct Engine {
    llama_model* model = nullptr;
    llama_context* ctx = nullptr;
    std::atomic<bool> stop{false};
};

extern "C" {

JNIEXPORT jlong JNICALL
Java_live_zaka_devdock_LlamaNative_loadModel(JNIEnv* env, jclass, jstring path, jint nCtx) {
    const char* p = env->GetStringUTFChars(path, nullptr);
    llama_backend_init();
    llama_model_params mp = llama_model_default_params();
    mp.n_gpu_layers = 0; // 纯 CPU；有 Vulkan 构建可调
    llama_model* model = llama_model_load_from_file(p, mp);
    env->ReleaseStringUTFChars(path, p);
    if (!model) return 0;
    llama_context_params cp = llama_context_default_params();
    cp.n_ctx = nCtx;
    cp.n_batch = 512;
    llama_context* ctx = llama_init_from_model(model, cp);
    if (!ctx) { llama_model_free(model); return 0; }
    auto* e = new Engine();
    e->model = model; e->ctx = ctx;
    return reinterpret_cast<jlong>(e);
}

JNIEXPORT jint JNICALL
Java_live_zaka_devdock_LlamaNative_generate(JNIEnv* env, jclass, jlong handle, jstring prompt,
                                            jfloat temp, jfloat topP, jint maxTokens, jobject callback) {
    auto* e = reinterpret_cast<Engine*>(handle);
    if (!e || !e->ctx) return -1;
    e->stop = false;
    const llama_vocab* vocab = llama_model_get_vocab(e->model);
    const char* p = env->GetStringUTFChars(prompt, nullptr);
    std::string text(p);
    env->ReleaseStringUTFChars(prompt, p);
    std::vector<llama_token> tokens(text.size() + 16);
    int n = llama_tokenize(vocab, text.c_str(), (int)text.size(), tokens.data(),
                           (int)tokens.size(), true, true);
    if (n < 0) return -2;
    tokens.resize(n);
    llama_memory_clear(llama_get_memory(e->ctx), true);
    llama_batch batch = llama_batch_get_one(tokens.data(), n);
    if (llama_decode(e->ctx, batch) != 0) return -3;

    llama_sampler* smpl = llama_sampler_chain_init(llama_sampler_chain_default_params());
    llama_sampler_chain_add(smpl, llama_sampler_init_top_p(topP, 1));
    llama_sampler_chain_add(smpl, llama_sampler_init_temp(temp));
    llama_sampler_chain_add(smpl, llama_sampler_init_dist(LLAMA_DEFAULT_SEED));

    jclass cbCls = env->GetObjectClass(callback);
    jmethodID onToken = env->GetMethodID(cbCls, "onToken", "(Ljava/lang/String;)V");
    std::string piece;
    for (int i = 0; i < maxTokens && !e->stop; i++) {
        llama_token tok = llama_sampler_sample(smpl, e->ctx, -1);
        if (llama_vocab_is_eog(vocab, tok)) break;
        char buf[256];
        int len = llama_token_to_piece(vocab, tok, buf, sizeof(buf), 0, true);
        if (len > 0) {
            piece.append(buf, len);
            // 按完整 UTF-8 边界回调，避免半个汉字
            size_t cut = piece.size();
            while (cut > 0 && (piece[cut - 1] & 0xC0) == 0x80) cut--;
            if (cut > 0 && (piece[cut - 1] & 0x80)) {
                int need = (piece[cut - 1] & 0xE0) == 0xC0 ? 2 : (piece[cut - 1] & 0xF0) == 0xE0 ? 3 : 4;
                if ((int)(piece.size() - (cut - 1)) < need) cut--;
            }
            if (cut > 0) {
                jstring s = env->NewStringUTF(piece.substr(0, cut).c_str());
                env->CallVoidMethod(callback, onToken, s);
                env->DeleteLocalRef(s);
                piece.erase(0, cut);
            }
        }
        llama_batch next = llama_batch_get_one(&tok, 1);
        if (llama_decode(e->ctx, next) != 0) { llama_sampler_free(smpl); return -4; }
    }
    if (!piece.empty()) {
        jstring s = env->NewStringUTF(piece.c_str());
        env->CallVoidMethod(callback, onToken, s);
        env->DeleteLocalRef(s);
    }
    llama_sampler_free(smpl);
    return 0;
}

JNIEXPORT void JNICALL
Java_live_zaka_devdock_LlamaNative_stopGenerate(JNIEnv*, jclass, jlong handle) {
    auto* e = reinterpret_cast<Engine*>(handle);
    if (e) e->stop = true;
}

JNIEXPORT void JNICALL
Java_live_zaka_devdock_LlamaNative_freeModel(JNIEnv*, jclass, jlong handle) {
    auto* e = reinterpret_cast<Engine*>(handle);
    if (!e) return;
    if (e->ctx) llama_free(e->ctx);
    if (e->model) llama_model_free(e->model);
    delete e;
}

} // extern "C"
