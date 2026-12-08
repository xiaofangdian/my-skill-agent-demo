---
name: node-runtime-check
description: 检查本机 Node 运行时与项目要求是否匹配。用户说「检查 Node 版本」「运行环境」「Node 够不够用」的时候使用。
---

## Node 运行时检查 Skill
这是操作手册。你手上有工具，但必须按照下面的顺序用，并按照固定格式汇报。

## 步骤（必须按顺序）
1. 先调用 `execute-command`, 命令用 `node -v`, 查看当前 Node 版本
2. 再调用 `read-file`, 读取当前目录下的 `package.json` 文件
3. 从 package.json 中找出 `engines.node` 字段，查看项目要求的 Node 版本（如果没有，就写「未声明」）
4. 根据工具返回结果作答，不要编造文件内容或命令输出

## 输出格式（必须严格遵守）
当前 Node 版本：（来自node -v命令输出）
项目要求的 Node 版本：（来自package.json的engines.node字段）
结论：（一句话判断是否满足）
