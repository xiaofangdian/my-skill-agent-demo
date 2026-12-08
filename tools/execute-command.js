/**
 * execute_command 工具：让 AI 能够在本地终端执行 shell 命令
 *
 * ⚠️ 安全提示：这会让 AI 拥有执行任意命令的能力，生产环境需要做白名单限制！
 *
 * 实现要点：
 *   Node.js 的 child_process.spawn() 是基于事件的异步 API，
 *   这里用 Promise 包装，收集完 stdout/stderr 后一次性返回结果。
 */

import { tool } from '@langchain/core/tools';
import { spawn } from 'node:child_process';
import { z } from 'zod';

export const executeCommandTool = tool(
    async ({ command }) => {
        console.log(`[Execute_command] 准备执行： ${command}`);

        // spawn 是事件驱动的，返回一个 Promise 让上层可以 await
        return new Promise((resolve, reject) => {
            // shell: true 让命令通过 shell 执行，支持管道、重定向等
            const child = spawn(command, { shell: true });
            let stdout = '';
            let stderr = '';

            // 监听标准输出，命令执行过程中会不断触发 data 事件
            child.stdout.on('data', (data) => {
                stdout += data.toString();
            });

            // 监听标准错误
            child.stderr.on('data', (data) => {
                stderr += data.toString();
            });

            // 进程启动失败时触发（比如命令不存在）
            child.on('error', (err) => {
                resolve('执行失败：' + `${err.message}`);
            });

            // 进程结束时触发，code 是退出码（0 表示成功）
            child.on('close', (code) => {
                // 把 stdout 和 stderr 合并输出
                const output = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n');
                console.log(`[Execute_command] 执行完成，${command}, 退出码：${code}`);
                // 如果没有任何输出，返回一个占位说明
                resolve(output || `(命令执行完成，退出码：${code}, 无输出)`);
            });
        });
    },
    {
        name: 'execute_command',
        description: '在本地终端执行一条命，并返回输出。command为要执行的字符串',
        schema: z.object({
            command: z.string().describe('要在本地执行的命令')
        })
    }
);