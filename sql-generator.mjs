import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { Ollama } from "ollama";
import EventSource from "eventsource";
import readline from "readline";
import dotenv from "dotenv";
import fs from "fs";
import path from "path";

dotenv.config();

// 1. Configuration
const MCP_SERVER_URL = process.env.MCP_SERVER_URL || "http://localhost:7070/sse";
const OLLAMA_HOST = process.env.OLLAMA_HOST || "http://localhost:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "kimi-k2-thinking:cloud";
const OUTPUT_DIR = "./generated-sql";

if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR);
}

const ollama = new Ollama({ host: OLLAMA_HOST });
const transport = new SSEClientTransport(
  new URL(MCP_SERVER_URL),
  { eventSource: (url) => new EventSource(url) }
);

const client = new Client({
  name: "SQL-Generator-Agent-Pro",
  version: "1.1.0",
}, {
  capabilities: {}
});

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

async function main() {
  console.log("------------------------------------------");
  console.log("Connecting to Java MCP Server...");
  try {
    await client.connect(transport);
    console.log("Connected to MCP Server!");
  } catch (err) {
    console.error("Failed to connect to MCP server. Check port 7070.");
    process.exit(1);
  }

  const { tools } = await client.listTools();
  console.log("Available Tools:", tools.map(t => t.name).join(", "));
  console.log(`Model: ${OLLAMA_MODEL}`);
  console.log("------------------------------------------");

  const ask = () => {
    rl.question("\nSQL 생성 요청 (종료: exit): ", async (userInput) => {
      if (userInput.toLowerCase() === 'exit') process.exit(0);

      let chatHistory = [
        { role: 'system', content: "You are a senior SQL developer. Use the provided tools to explore the database schema and generate accurate SQL queries. When you need to call a tool, output ONLY a JSON block like this: { \"tool\": \"tool_name\", \"args\": { ... } }." }
      ];

      try {
        console.log(`[${OLLAMA_MODEL}] 분석 중...`);
        
        // --- Step 1: Initial tool decision ---
        const toolPrompt = `User request: ${userInput}\n\nAvailable tools:\n${JSON.stringify(tools, null, 2)}\n\nDecide which tool to call. Usually, start with 'search_tables' to find relevant tables. Return ONLY the JSON.`;
        chatHistory.push({ role: 'user', content: toolPrompt });
        
        let response = await ollama.chat({ model: OLLAMA_MODEL, messages: chatHistory });
        let decision = JSON.parse(response.message.content.match(/\{[\s\S]*\}/)[0]);
        console.log(`[Action] ${decision.tool} 실행...`);

        // --- Step 2: Execute Tool & Handle Fallback ---
        let toolResult = await client.callTool({ name: decision.tool, arguments: decision.args });
        let dataFromDb = toolResult.content[0].text;

        // Check if keyword search returned nothing
        if (decision.tool === 'search_tables' && (dataFromDb === '[]' || dataFromDb.length < 5)) {
          console.log(`[Fallback] 키워드 검색 결과가 없습니다. 전체 목록에서 유사 테이블을 탐색합니다...`);
          
          const indexResult = await client.callTool({ name: "get_table_list", arguments: {} });
          const fullIndex = indexResult.content[0].text;
          
          const retryPrompt = `The keyword search for "${userInput}" returned no results. Here is the full list of tables:\n${fullIndex}\n\nIdentify the most relevant table for the user's intent. Return ONLY the JSON: { "tool": "get_table_schema", "args": { "tableName": "selected_table" } }`;
          
          chatHistory.push({ role: 'user', content: retryPrompt });
          const retryResponse = await ollama.chat({ model: OLLAMA_MODEL, messages: chatHistory });
          
          const nextDecisionMatch = retryResponse.message.content.match(/\{[\s\S]*\}/);
          if (nextDecisionMatch) {
            const nextDecision = JSON.parse(nextDecisionMatch[0]);
            console.log(`[Action] AI 추천 테이블 발견: ${nextDecision.args.tableName}`);
            const finalToolResult = await client.callTool({ name: nextDecision.tool, arguments: nextDecision.args });
            dataFromDb = finalToolResult.content[0].text;
          } else {
            console.log("[AI] 관련 테이블을 찾을 수 없습니다.");
            ask(); return;
          }
        } else if (decision.tool === 'search_tables') {
            // Keyword search worked, but we still need the schema of the first found table
            const foundTables = JSON.parse(dataFromDb);
            const targetTable = foundTables[0].tableName;
            console.log(`[Action] 발견된 테이블 스키마 조회: ${targetTable}`);
            const schemaResult = await client.callTool({ name: "get_table_schema", arguments: { tableName: targetTable } });
            dataFromDb = schemaResult.content[0].text;
        }

        // --- Step 3: Final SQL Generation ---
        const finalPrompt = `Retrieved Schema Information:\n${dataFromDb}\n\nGenerate the SQL query for: "${userInput}". 
        Output format:
        1. SQL in a code block.
        2. Brief explanation in Korean.
        3. A suggested filename at the end: [FILENAME]: suggested_name`;
        
        chatHistory.push({ role: 'user', content: finalPrompt });
        const finalResponse = await ollama.chat({ model: OLLAMA_MODEL, messages: chatHistory, stream: true });

        process.stdout.write("\n================ RESULT ================\n");
        let fullFinalText = "";
        for await (const part of finalResponse) {
          process.stdout.write(part.message.content);
          fullFinalText += part.message.content;
        }
        process.stdout.write("\n========================================\n");

        // --- Step 4: Save to File ---
        const sqlMatch = fullFinalText.match(/```sql\n([\s\S]*?)```/) || fullFinalText.match(/```\n([\s\S]*?)```/);
        const fileNameMatch = fullFinalText.match(/\[FILENAME\]:\s*([a-z0-9_]+)/i);

        if (sqlMatch) {
          const sqlContent = sqlMatch[1].trim();
          const baseName = fileNameMatch ? fileNameMatch[1].trim().toLowerCase() : "query";
          const dateStr = new Date().toISOString().split('T')[0];
          const filePath = path.join(OUTPUT_DIR, `${baseName}_${dateStr}.sql`);
          
          fs.writeFileSync(filePath, `-- User Request: ${userInput}\n\n${sqlContent}\n`);
          console.log(`[File Saved] ${filePath}`);
        }

      } catch (error) {
        console.error("Error:", error.message);
      }
      ask();
    });
  };

  ask();
}

main().catch(console.error);
