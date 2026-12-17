"""Server-only DashScope adapter. Never send credentials to the browser."""
import asyncio
import os

import httpx

URLS = {
    'cn': 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    'intl': 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions',
}
SYSTEM = '你是一位中文语音助手，以简明的文字回答用户。你没有执行工具，不要声称已经代用户执行操作。'


class ReplyError(Exception):
    """A short, safe error description suitable for displaying in the UI."""


class Qwen:
    def __init__(self):
        self.key = os.getenv('DASHSCOPE_API_KEY', '').strip()
        self.model = os.getenv('DASHSCOPE_MODEL', '').strip() or 'qwen-plus'
        self.url = URLS.get(os.getenv('DASHSCOPE_REGION', 'cn').strip().lower())

    @property
    def config_error(self):
        if not self.key:
            return '未配置 DASHSCOPE_API_KEY，未请求通义千问。'
        if not self.url:
            return 'DASHSCOPE_REGION 应为 cn 或 intl，未请求通义千问。'
        return ''

    async def reply(self, http, history, question):
        if self.config_error:
            raise ReplyError(self.config_error)
        messages = [{'role': 'system', 'content': SYSTEM}]
        for prompt, reply in history:
            messages.extend([{'role': 'user', 'content': prompt},
                             {'role': 'assistant', 'content': reply}])
        messages.append({'role': 'user', 'content': question})
        try:
            response = await asyncio.wait_for(http.post(
                self.url,
                headers={'Authorization': f'Bearer {self.key}'},
                json={'model': self.model, 'messages': messages, 'max_tokens': 600, 'stream': False},
                follow_redirects=False,
            ), timeout=25)
        except (TimeoutError, httpx.TimeoutException) as error:
            raise ReplyError('通义千问请求超时，实时监听不受影响。') from error
        except httpx.RequestError as error:
            raise ReplyError('无法连接通义千问，请检查本地网络。') from error

        if response.status_code in (401, 403):
            raise ReplyError('通义千问鉴权失败，请检查 Key、地域和模型权限。')
        if response.status_code == 429:
            raise ReplyError('通义千问请求受限，请检查服务额度或稍后重试。')
        if not response.is_success:
            raise ReplyError(f'通义千问请求失败（HTTP {response.status_code}），请检查模型和服务配置。')
        try:
            text = response.json()['choices'][0]['message']['content']
        except (ValueError, KeyError, IndexError, TypeError) as error:
            raise ReplyError('通义千问返回了无法读取的回复。') from error
        if not isinstance(text, str) or not text.strip():
            raise ReplyError('通义千问未返回文字内容。')
        return text.strip()
