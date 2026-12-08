// ============ 项目依赖导入 ============
// LangChain 的 OpenAI 兼容模型（DeepSeek API 完全兼容 OpenAI 格式，所以用这个）
import { ChatOpenAI } from '@langchain/openai';
// 终端彩色输出库，让 console.log 带上颜色
import chalk from 'chalk';
// 自动加载 .env 文件到 process.env
import 'dotenv/config';
// Node.js 内置的 Promise 版文件系统 API
import fs from 'node:fs/promises';
// Node.js 内置的路径处理工具
import path from 'node:path';
// Zod：用来定义数据校验的 schema，LangChain 工具注册需要它
import { z } from 'zod';
// LangChain 的 tool() 函数：把普通 JS 函数包装成 AI 可调用的工具
import { tool } from '@langchain/core/tools';
// LangChain 的三种消息类型：系统指令、用户输入、工具返回
import { SystemMessage, HumanMessage, ToolMessage } from '@langchain/core/messages';

// 本地项目自定义的两个工具
import { readFileTool } from './tools/read-file.js';
import { executeCommandTool } from './tools/execute-command.js';

// Skill 技能目录：每个子目录代表一个 skill，里面必须有 SKILL.md 操作手册
const SKILLS_DIR = './skills';

// 获取 DeepSeek API Key
// ⚠️ 实际项目中不要硬编码，应该用 process.env.DEEPSEEK_API_KEY 从 .env 读取
function requireApiKey() {
    return 'sk-3a22d6c9645544658918740835ccb934';
}


/**
 * 解析 SKILL.md 文件，提取 YAML frontmatter 和正文
 *
 * SKILL.md 格式示例：
 * ```markdown
 * ---
 * name: project-glance
 * description: 快速了解当前项目
 * ---
 *
 * # 操作手册正文
 * 步骤1：执行 ls
 * 步骤2：读取 package.json
 * ```
 *
 * @param {string} raw - SKILL.md 的完整文件内容
 * @returns {{ name: string, description: string, body: string }}
 */
function parseSkillMarkdown(raw) {
    // 正则匹配 YAML frontmatter：以 --- 开头和结尾的区域
    // [\s\S]*? 是非贪婪匹配，确保遇到第一个 --- 就停止
    const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);

    // 如果没有 frontmatter，整个文件内容都当作 body
    if (!match) {
        return {
            name: '',
            description: '',
            body: raw.trim()
        };
    }

    // 逐行解析 frontmatter 中的 key: value
    const meta = {};
    for (const line of match[1].split('\n')) {
        const i = line.indexOf(':');
        if (i === -1) continue;
        // 第一个冒号前是 key，后面是 value
        meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }

    // match[2] 是 frontmatter 之后的正文（操作手册）
    return {
        name: meta.name || '',
        description: meta.description || '',
        body: match[2].trim()
    };
}

/**
 * 扫描 skills/ 目录，构建 Skill 目录（只加载 name + description，不加载完整手册）
 *
 * 为什么只加载元信息？
 *   因为 System Prompt 里只需要告诉 AI "有哪些 skill 可用"，
 *   完整操作手册太长了，不适合全部塞进 prompt。
 *   等 AI 判定需要用某个 skill 时，再通过 load_skill 工具按需加载。
 *
 * @returns {Promise<Array<{ name: string, description: string, path: string }>>}
 */
async function loadSkillCatalog() {
    // 读取 skills/ 下的所有条目（withFileTypes: true 让我们可以区分文件和目录）
    const entries = await fs.readdir(SKILLS_DIR, { withFileTypes: true });

    const catalog = [];
    for (const ent of entries) {
        // 只处理子目录，跳过任何散落的文件
        if (!ent.isDirectory()) {
            continue;
        }

        // 约定：每个 skill 子目录下必须有一个 SKILL.md
        const skillPath = path.join(SKILLS_DIR, ent.name, 'SKILL.md');
        try {
            const raw = await fs.readFile(skillPath, 'utf-8');
            const { name, description } = parseSkillMarkdown(raw);
            catalog.push({
                name: name || ent.name,           // frontmatter 里的 name 优先，否则用目录名
                description: description || '(无描述)',
                path: skillPath                    // 保存路径，后续 load_skill 时用
            });
        } catch (error) {
            console.error(`加载技能失败：${skillPath}，错误信息：${error.message}`);
        }
    }

    return catalog;
}

// ============ 主流程 ============
async function main() {
    // 1. 准备 API Key 和 Skill 目录
    const apiKey = requireApiKey();
    const catalog = await loadSkillCatalog();

    // 打印已加载的 skill，方便调试
    console.log(chalk.green(`已加载技能目录，共 ${catalog.length} 个技能`));
    for (const s of catalog) {
        console.log(`- ${s.name}: ${s.description}`);
    }
    console.log('\n');

    // 2. 把 catalog 格式化成纯文本，后面塞进 SystemMessage 里
    const categoryText = catalog
        .map(s => `- name: ${s.name}\n description: ${s.description}`)
        .join('\n');

    // 3. 注册 load_skill 工具（这是本项目自定义的核心工具）
    //    工作原理：AI 看到 Skill 目录的名称和描述后，如果判断某个 skill 匹配用户需求，
    //    就会调用这个工具，把完整的 SKILL.md 手册加载进来作为 prompt 上下文。
    const loadSkillTool = tool(
        // 工具的实际执行逻辑
        async ({ skill_name }) => {
            // 在 catalog 里查找 skill
            const hit = catalog.find(s => s.name === skill_name);
            if (!hit) {
                // 找不到时返回提示 + 可用列表，让 AI 知道该用哪个名字
                return `未找到技能：${skill_name} 可用技能：${catalog.map(s => s.name).join(', ')}`;
            }

            // 读取 SKILL.md 完整内容
            const raw = await fs.readFile(hit.path, 'utf-8');
            const { name, description, body } = parseSkillMarkdown(raw);

            console.log(chalk.yellow(`[load_skill] 已加载手册：${name}，描述：${description}`));

            // 返回格式化的手册内容，会作为 ToolMessage 回写给 AI
            return [
                `已加载 skill ${name}`,
                `description: ${description}`,
                '',
                '以下操作手册，请严格遵守：',
                body
            ].join('\n');
        },
        // 工具的元信息：name、description、参数 schema
        // AI 就是靠这些信息来决定什么时候调用这个工具、传什么参数
        {
            name: 'load_skill',
            description: '按照名称加载某个skill的完整手册，若用户任务匹配目录中的某个skill，应先调用本工具再行动',
            schema: z.object({
                skill_name: z.string().describe('skill的name, 必须来自目录')
            })
        }
    )

    // 4. 初始化 DeepSeek 模型
    //    ChatOpenAI 来自 @langchain/openai，它兼容所有 OpenAI 格式的 API
    //    DeepSeek 完全兼容 OpenAI 的接口协议，所以可以直接用
    const model = new ChatOpenAI({
        modelName: 'deepseek-chat',          // DeepSeek 可用的模型：deepseek-chat（对话）或 deepseek-reasoner（推理）
        temperature: 0.2,                     // 温度越低越严谨，越高越有创造性。工具调用场景建议低一些
        apiKey: apiKey,
        configuration: {
            baseURL: 'https://api.deepseek.com',  // ⚠️ 关键点：必须指定 DeepSeek 的地址
        },                                          //   不写的话默认会请求 https://api.openai.com
    });

    // 5. 把三个工具绑定到模型上
    //    模型调用 invoke() 时会自动拿到 "函数调用" 能力
    const tools = [loadSkillTool, readFileTool, executeCommandTool];
    const modelWithTools = model.bindTools(tools);

    // 6. 构建初始消息列表（这就是发给 AI 的完整上下文）
    const userQuestion = process.argv.slice(2).join(' ') || '请做一次项目速览，看看当前目录是什么项目';
    const messages = [
        // SystemMessage：给 AI 定规则和角色
        // 核心设计：只告诉 AI "有哪些 skill 可用"，让 AI 自己判断要不要 load_skill
        new SystemMessage([
            `你是带Skill机制的本地助手`,
            '',
            '可用Skill目录（只有名称和描述，没有全文）：',
            categoryText,
            '',
            '可用工具：',
            '- load_skill: 加载某个本地操作skill',
            '- read_file: 读取文件',
            '- execute_command: 执行本地命令',
            '',
            '规则：',
            '1. 若用户任务匹配某个skill的description，必须load_skill',
            '2. 加载后严格按照该手册的步骤与输出格式行动',
            '3. 手册要求调用read_file / execute_command时，必须真实调用，不要编造结果',
            '4. 若不匹配任何Skill，可直接回答'
        ].join('\n')),
        // HumanMessage：用户的问题
        new HumanMessage(userQuestion),
    ];

    console.log(chalk.green(`--- 用户问题：---`));
    console.log(`${userQuestion} \n`);
    console.log(chalk.green(`--- Agent开始：发现 → 加载Skill → 按手册用工具 ---`));

    // 7. 发起第一次请求：AI 可能直接回答，也可能返回 tool_calls
    let response = await modelWithTools.invoke(messages);

    // 把 AI 的回复加入消息列表，后续如果 AI 要继续调用工具，需要带上历史上下文
    messages.push(response);

    // ============ Agent 主循环 ============
    // 工作原理：
    //   AI 返回 tool_calls → 我们执行工具 → 把结果作为 ToolMessage 回给 AI
    //   直到 AI 不再调用工具（tool_calls 为空），说明任务完成了
    //
    // 这就是 ReAct (Reasoning + Acting) 模式的实现
    let iteration = 1;
    while (response.tool_calls?.length) {
        console.log(chalk.cyan(`\n--- 第${iteration}轮调用工具: ${response.tool_calls.length} 个工具---`));

        // 并行执行所有工具调用（AI 一次可能要求调用多个工具）
        // Promise.all 让它们同时跑，而不是一个等一个
        const toolResults = await Promise.all(
            response.tool_calls.map(async (toolCall) => {
                // 按名字找到对应的工具
                const selected = tools.find(t => t.name === toolCall.name);
                if (!selected) {
                    return `未找到工具：${toolCall.name}`;
                }

                // 打印调用信息，方便调试观察 AI 在干什么
                console.log(`调用${toolCall.name}，参数：${JSON.stringify(toolCall.args)}`);
                try {
                    // 执行工具，args 就是 AI 传过来的参数
                    const output = await selected.invoke(toolCall.args);
                    // 工具返回值统一转成字符串（LLM 只能读文本）
                    return typeof output === 'string' ? output : JSON.stringify(output);
                } catch (error) {
                    // 工具报错时也把错误信息回给 AI，让 AI 知道出错了
                    return `错误：${error.message}`;
                }
            })
        );

        // 把每个工具的执行结果包装成 ToolMessage，追加到消息历史里
        // tool_call_id 必须和 AI 发起调用时的 id 一致，否则 AI 会对不上号
        response.tool_calls.forEach((toolCall, index) => {
            console.log(chalk.yellow(`工具调用结果：${toolCall.name} → ${toolResults[index]}`));

            messages.push(
                new ToolMessage({
                    content: toolResults[index],
                    tool_call_id: toolCall.id,
                })
            )
        });

        // 带着更新后的消息历史，再次请求 AI
        // AI 看完工具结果后，可能继续调用新工具，也可能给出最终回答
        response = await modelWithTools.invoke(messages);
        messages.push(response);
        iteration++;
    }

    // 循环结束，AI 不再调用工具了，输出最终回答
    console.log(chalk.green(`\n--- Agent完成，最终回答：---`));
    console.log(String(response.content));
}

await main();