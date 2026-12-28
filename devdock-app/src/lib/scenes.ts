import {
  Bug,
  GitPullRequest,
  Server,
  Terminal,
  Layers,
  Wifi,
  BookOpen,
  MessagesSquare,
  type LucideIcon,
} from 'lucide-react';

export interface Scene {
  id: string;
  label: string;
  icon: LucideIcon;
  template: string;
}

export const SCENES: Scene[] = [
  {
    id: 'debug',
    label: '排查报错',
    icon: Bug,
    template: '帮我排查这个报错，现象和日志我贴在下面：\n\n',
  },
  {
    id: 'review',
    label: '代码审查',
    icon: GitPullRequest,
    template: '帮我审查这段代码，指出正确性、边界条件、性能和可读性问题，并给出修改后的版本：\n\n',
  },
  {
    id: 'ops',
    label: '服务器排障',
    icon: Server,
    template: '服务器/容器出了状况，帮我按顺序定位问题：\n\n',
  },
  {
    id: 'script',
    label: '写个脚本',
    icon: Terminal,
    template: '帮我写一个脚本，需求和运行环境是：\n\n',
  },
  {
    id: 'arch',
    label: '技术选型',
    icon: Layers,
    template: '我在做技术选型，业务场景和约束条件是这样的：\n\n',
  },
  {
    id: 'net',
    label: '网络与硬件',
    icon: Wifi,
    template: '我的网络/硬件环境有问题，帮我判断和排查：\n\n',
  },
  {
    id: 'learn',
    label: '讲清一个技术点',
    icon: BookOpen,
    template: '把下面这个技术点讲清楚，带上能上手的例子：\n\n',
  },
  {
    id: 'interview',
    label: '出题考我',
    icon: MessagesSquare,
    template:
      '围绕「后端 / 前端 / 运维 / 算法」里挑一个方向出面试题考我：一次只出一题，由浅入深，我答完你再点评并补充。',
  },
];
