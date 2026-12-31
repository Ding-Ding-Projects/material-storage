// The tools that work through the host: the API client and models on this computer.
import { redraw } from '../../load';
import type { Tool } from './registry';

export const FEAT_API: Tool[] = [
  { id: 'api', icon: 'send', titleKey: 'api.title', host: true, about: ['Build, send and check web requests', '砌請求、寄出去、檢查回覆'], words: 'http rest postman request curl headers collection', load: () => import('./api/view').then((m) => ({ view: (p: string[]) => m.view(p, redraw) })) },
  { id: 'models', icon: 'neurology', titleKey: 'models.title', host: true, about: ['Find, fetch and chat with models that run here', '搵、下載同喺呢度行嘅模型傾偈'], words: 'ollama llm ai chat model local gemma qwen llama', load: () => import('./models/view').then((m) => ({ view: (p: string[]) => m.view(p, redraw) })) },
];
