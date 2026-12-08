/**
 * read_file 工具：让 AI 能够读取本地文件内容
 *
 * 这是 Agent 扩展能力的核心思路：
 *   AI 本身无法访问文件系统，通过 tool() 把原生 JS 函数注册进去，
 *   AI 就可以通过 "函数调用" 机制来间接读取文件了。
 */

import { tool } from '@langchain/core/tools';
import fs from 'node:fs/promises';
import { z } from 'zod';

export const readFileTool = tool(
    // ============ 工具的实际执行逻辑 ============
    // LangChain 会根据 schema 自动把参数解构过来
    async ({ filePath }) => {
        try {
            // 'utf-8' 返回字符串，不传则返回 Buffer
            const content = await fs.readFile(filePath, 'utf-8');
            console.log(`[Read_file] 已读取文件： ${filePath}， 字节大小：${content.length}`);
            return content;
        } catch (error) {
            // 文件不存在、权限不足等都会走到这里
            console.error(`[Read_file] 读取文件失败： ${filePath}， 错误信息：${error.message}`);
            // 返回错误字符串而不是 throw，让 AI 知道发生了什么
            return `读取文件失败：${error.message}`;
        }
    },
    // ============ 工具的元信息 ============
    // AI 是根据这些描述来判断 "什么时候该调用这个工具" 的
    {
        name: 'read_file',                                              // 工具名，AI 调用时用这个名字
        description: '读取本地文件内容。filePath为要读取的文件路径',        // AI 决定是否调用的关键依据
        schema: z.object({
            filePath: z.string().describe('要读取的文件路径')              // 参数的类型 + 含义描述
        })
    }
)