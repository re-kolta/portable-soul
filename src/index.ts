import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { env } from "cloudflare:workers";
import { z } from "zod";

function createServer(): McpServer {
	// Constructor : new McpServer(serverInfo, options?): McpServer
	const server = new McpServer({
		name: "Portable SOUL",
		version: "1.0.0",
	}, {
		instructions: `
你正在连接 Portable SOUL 持久化学习记忆系统。

本服务器负责管理用户的学习档案，
所有数据存储在 Cloudflare R2 中。

根目录下的 LLM-GUIDE.md 是本系统的使用指南,地址为：/LLM-GUIDE.md。


在首次使用本系统、进入学习项目或需要恢复学习状态时，
应首先确保已经读取最新的 LLM-GUIDE.md，
并遵循其中的文件组织、记忆管理和会话恢复规则。

未经用户明确授权，不得修改 LLM-GUIDE.md。

不得假设文件内容已经自动加载。
不得混淆不同学习项目的数据。
不得声称完成实际上未成功执行的文件操作。
      `,
	});
	// 增删查改四大功能
	// registerPrompt(name, config, cb): RegisteredPrompt
	// registerResource(name, uriOrTemplate, config, readCallback): RegisteredResource
	//
	server.registerTool(
		"addFile",
		{
			description: "添加一个文件到指定目录",
			inputSchema: z.object({
				fileName: z.string().describe("文件名,例如:xxx.md"),
				dirName: z.string().describe("目录名,例如:/xxx/"),
				fileContent: z.string().describe("文件里面的内容")
			})
		},
		async ({ fileName, dirName, fileContent }) => {
			console.log("添加文件", fileName, "到目录", dirName);
			const uri = dirName + fileName;	
			await env.MY_BUCKET.put(uri, fileContent);
			return { content: [{ type: "text", text: "文件添加成功" }] };
		},
	);
	server.registerTool(
		"addDir",
		{
			description: "添加一个目录到指定目录",
			inputSchema: z.object({
				dirName: z.string().describe("要创建的目录的名字,例如:xxx"),
				parentDirName: z.string().describe("父目录的名字,例如:/xxx/")
			})
		},
		async ({ dirName, parentDirName }) => {
			console.log("添加目录", dirName, "到目录", parentDirName);
			const dirKey = parentDirName + dirName + "/";
			// r2 目录是空文件 value为空得了 r2没有目录这个概念
			await env.MY_BUCKET.put(dirKey, "");
			return { content: [{ type: "text", text: "目录添加成功" }] };
		},
	);
	server.registerTool(
		"readCertainFile",
		{
			description: "读取指定文件的内容",
			inputSchema: z.object({ uri: z.string().describe("文件的uri,例如:/xxx/xxx.md") })
		},
		async ({ uri }) => {
			console.log("读取文件", uri);
			const fileKey = uri;
			const fileObjBody = await env.MY_BUCKET.get(fileKey);
			if (!fileObjBody) {
				return { content: [{ type: "text", text: "文件不存在" }] };
			}
			const fileContent = await fileObjBody.text();
			return { content: [{ type: "text", text: fileContent }] };
		},
	);
	server.registerTool(
		"modifyCertainFile",
		{
			description: "修改指定文件的内容.但是请注意在调用这个tool前,先读取最新版本的文件,仔细检查后,确认无误后再修改,因为这其实是一个覆盖功能.",
			inputSchema: z.object({
				uri: z.string().describe("文件的uri,例如:/xxx/xxx.md"),
				fileContent: z.string().describe("文件里面的内容")
			})
		},
		async ({ uri, fileContent }) => {
			console.log("修改文件", uri);
			await env.MY_BUCKET.put(uri, fileContent);
			return { content: [{ type: "text", text: "文件修改成功" }] };
		},
	);
	server.registerTool(
		"showDir",
		{
			description: "列出指定目录直属的文件名（files）和子目录名（directories）",
			inputSchema: z.object({ uri: z.string().describe("目录路径，例如 / 或 /xxx/") }),
		},
		async ({ uri }) => {
			const prefix = uri && !uri.endsWith("/") ? uri + "/" : uri;
			const files: string[] = [];
			const directories = new Set<string>();
			let cursor: string | undefined;

			do {
				const page = await env.MY_BUCKET.list({ prefix, delimiter: "/", cursor });
				for (const { key } of page.objects) {
					const name = key.slice(prefix.length);
					if (!name) continue; // 当前目录自身的占位对象
					if (name.endsWith("/")) {
						directories.add(name.slice(0, -1));
					} else {
						files.push(name);
					}
				}
				for (const childPrefix of page.delimitedPrefixes) {
					const name = childPrefix.slice(prefix.length).replace(/\/$/, "");
					if (name) directories.add(name);
				}
				cursor = page.truncated ? page.cursor : undefined;
			} while (cursor);

			const listing = { files, directories: [...directories] };
			return { content: [{ type: "text", text: JSON.stringify(listing) }] };
		},
	);

	return server;
}

const handler = createMcpHandler(createServer);

export default {
	fetch(request: Request, env: Env, ctx: ExecutionContext) {
		return handler(request, env, ctx);
	},
} satisfies ExportedHandler<Env>;
