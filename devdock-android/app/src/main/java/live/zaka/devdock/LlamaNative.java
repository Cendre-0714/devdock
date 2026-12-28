package live.zaka.devdock;

/** llama.cpp JNI 绑定（native 源码在 devdock-android/cpp/，需 NDK+CMake 编译 libdevdock_llama.so）。 */
public final class LlamaNative {
    static {
        System.loadLibrary("devdock_llama");
    }

    private LlamaNative() {
    }

    public interface TokenCallback {
        void onToken(String text);
    }

    /** 加载 GGUF 模型，成功返回句柄（非 0）。ctx 为上下文长度。 */
    public static native long loadModel(String path, int ctx);

    /** 流式生成：每 token 回调一次；返回 0 正常，负数错误。stopFlag 由 stop() 置位。 */
    public static native int generate(long handle, String prompt, float temperature, float topP,
                                      int maxTokens, TokenCallback callback);

    public static native void stopGenerate(long handle);

    public static native void freeModel(long handle);
}
