# SideTalk Lab · 语音拒识测试台

用麦克风实时音频流测试 **Silero VAD → faster-whisper ASR → SideTalk → 通义千问**，无需先录一段或上传文件。`0`（拒识）不请求助手；`1`（不拒识）调用阿里云百炼通义千问，生成文字回复。没有 TTS 或指令执行工具。页面展示转写、判定、上下文和耗时；助手生成文字期间实时音频仍在上行。

## 本地启动（真实测试）

1. 将项目文件放到本地。准备 Python 3.11，并将你已有的 `sidetalk_client.py` 放在 `server.py` 旁，或确保 `from sidetalk_client import SideTalkClient` 能导入；本项目不包含模型权重或 SideTalk 客户端源码。
2. 按你的 SideTalk 项目说明启动 `sidetalk_server.py`（默认地址 `http://127.0.0.1:8000`）。可先按你原有的方式执行 `python sidetalk_client.py --server http://127.0.0.1:8000 --prompt "..." --input "..."`，确认单条调用能返回 `0` 或 `1`。
3. 在项目根目录执行：

   ```bash
   python -m venv .venv
   # macOS / Linux
   source .venv/bin/activate
   # Windows PowerShell 改用：.\.venv\Scripts\Activate.ps1
   python -m pip install -r requirements.txt
   # 使用你自己的阿里云百炼 Key，仅在本地进程环境配置，不要提交到 Git：
   export DASHSCOPE_API_KEY='<你的百炼 Key>'
   # Windows PowerShell 改用：$env:DASHSCOPE_API_KEY = '<你的百炼 Key>'
   python -m uvicorn server:app --host 127.0.0.1 --port 8765 --ws-max-size 65536
   ```

4. 在 Chrome / Edge 中打开 **http://127.0.0.1:8765/**，配置静音阈值和 SideTalk Prompt，点 **开启实时监听**并授权。看到「正在监听」后直接说话；停顿后自动切轮、转写和判定。通过判定的轮次会在「助手回复」里显示文字。结束监听会关闭麦克风，并等候已收到的有效尾段和已排队回复处理完毕（界面有收尾超时保护）。

没有百炼 Key 时依然可单独测试 VAD、ASR、SideTalk，助手区会提示未配置。助手服务需要出网、对应地域的 Key 与模型调用权限，可能产生费用。

本地默认端口 `8765`，与模型端口 `8000` 分开。`/api/health` 只确认 Python Web 服务可达，不探测 ASR 或 SideTalk。首次转写默认下载 Whisper `small` 模型，冷启动会计入首轮耗时；离线时可将 `WHISPER_MODEL` 指向本地模型目录。CPU 是默认配置。

| 环境变量 | 默认值 | 用途 |
|---|---|---|
| `SIDETALK_SERVER` | `http://127.0.0.1:8000` | 传给 `SideTalkClient` 的地址 |
| `SIDETALK_PROMPT` | `server.py` 的 `DEFAULT_PROMPT` | 页面留空时的服务端 Prompt；页面非空优先 |
| `WHISPER_MODEL` | `small` | 多语言模型名或模型目录 |
| `WHISPER_DEVICE` | `cpu` | ASR 推理设备 |
| `WHISPER_COMPUTE_TYPE` | `int8` | ASR 计算精度 |
| `ASR_LANGUAGE` | `zh` | 转写语言；设为空字符串使用自动检测 |
| `DASHSCOPE_API_KEY` | 无 | 用户自行配置的百炼 API Key，仅后端读取 |
| `DASHSCOPE_MODEL` | `qwen-plus` | 账号有权限的文字模型 |
| `DASHSCOPE_REGION` | `cn` | `cn` 为中国内地（北京），`intl` 为国际站（新加坡），须与 Key 和模型地域一致 |

建议在自己的 `SideTalkClient` 中配置 HTTP 请求超时，避免模型无响应时阻塞后续判定。

## 接入约定与时延

- 浏览器通过同源 `/ws/audio` 发送 16 kHz / 单声道 / PCM16 小端帧。Silero 每 32 ms 更新一次；静音阈值为 300–1500 ms（默认 600 ms，按帧向上取整）。长段上限为约 30 秒，连续无有效人声不启动转写。
- 音频采集、切段与助手生成并行。SideTalk 仍在 VAD 端点后判定，不做逐字 ASR。仅 `output=1` 的当轮转写进入独立助手队列；助手按顺序生成，使用该会话最近五个成功问答作为上下文。通过 WebSocket 的 `assistant` 事件按轮次返回生成状态、完整文字或错误。助手请求失败不改变 SideTalk 结果。
- `server.py` 中 `client().predict(prompt, text)` 的第二个参数是一个 JSON **字符串**，例如：`{"history":[{"text":"给我两个休息建议","output":1,"assistant":"站起来伸展，或者喝杯水。"}],"current":"第一个怎么做？"}`。`history` 按时间从早到晚，最多含五轮已判定的用户转写（含拒识），不含当前轮。若该轮已有完整助手回复，附加可选的 `assistant` 字段；未生成完、失败或拒识的轮次没有此字段。SideTalk 不等待千问：下一次判定只使用当时已完成的回复，晚到的回复从再下一次请求可用（若仍在窗口内）。页面「对话上下文」显示当次判定的快照，不会被晚到的回复改写。如果训练端需要其他格式，修改 `format_input()` 并同步自定义 SideTalk Prompt。
- ASR 耗时包含转写与模型首次加载；推理耗时包含 `predict` 调用；端点后总耗时从后端完成切段算起，含排队，不含设定的静音等待、浏览器音频上行或结果渲染。它不是从用户停嘴到界面出结果的人感时延，不含 LLM。助手回复卡另计通义千问请求耗时，不含其队列等待。
- 错误不会被当成 `0` 或 `1`；空转写、服务失败、队列满在页面提示。音频和对话不写入文件、浏览器持久存储或数据库；会话内存随录音会话结束或页面刷新释放（页面仍展示最后结果直至刷新、新会话或清空）。SideTalk 服务会收到当轮转写、历史转写及其中已完成的助手文字回复和 SideTalk Prompt，其日志和存储由你管理。配置 Key 后，仅被放行的转写和先前成功问答会作为文字上下文发送给阿里云；不会发送音频、拒识轮次或 SideTalk Prompt。请按百炼的数据政策选择测试素材。只绑定本机，不要直接对外暴露。

## 预览与验收

静态入口 `index.html` 支持「运行演示」，含 S1–S4 和「对照 · 主用户唤起 AI」。演示使用预设文本、回复、时延与标签，不访问麦克风或模型。项目无已发布的公网地址；静态托管不能运行本项目的 Python 服务。

真实验收时先问助手「用一句话解释什么是声学端点检测」，若 SideTalk 返回 `1`，应生成一条文字回答。等回复完成后追问「能举个例子吗？」，确认「对话上下文」里上一轮同时有用户转写和助手回复。也可另测生成中继续和旁人说话，检查实时输入电平仍更新；若该轮返回 `0`，确认助手区显示「未发送给助手」，且没有该轮回复。依次验证 S1–S4 并记录实际输出。再去掉 Key 启动，确认拒识管线仍工作，放行轮次仅显示「未配置」提示。

**边界：** SideTalk 此处只接收文本。Silero 不区分主说话人、陌生人和电子播报，也不分离重叠人声。若相同转写来自不同人或设备，仅凭文字可能无法区分；评估业务效果时应单独记录这些场景，必要时再接入说话人或声源特征。当前未运行真实麦克风、ASR、用户 SideTalk 服务和百炼账号的端到端联调。
