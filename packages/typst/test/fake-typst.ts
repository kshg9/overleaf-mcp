import * as Y from "yjs";

import { createInitialYjsUpdate, decodeYjsText } from "../src/yjs.js";

export interface FakeFile {
  id: string;
  name: string;
  multiplayable: boolean;
  yjsUpdates: Uint8Array[];
  blob?: Uint8Array;
  version: number;
}

function rawMeta(file: FakeFile) {
  return {
    id: file.id,
    name: file.name,
    isMultiplayable: file.multiplayable,
    lastChange: { date: 1700000000000 },
    size: file.multiplayable ? decodeYjsText(Y.mergeUpdates(file.yjsUpdates)).length : (file.blob?.byteLength ?? 0),
    version: file.version,
    magicKind: file.multiplayable ? null : "image/png",
    etag: null,
  };
}

async function bodyBytes(body: BodyInit | null | undefined): Promise<Uint8Array> {
  if (!body) return new Uint8Array();
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  if (ArrayBuffer.isView(body)) {
    return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
  }
  if (typeof body === "string") return new TextEncoder().encode(body);
  if (body instanceof Blob) return new Uint8Array(await body.arrayBuffer());
  throw new Error("Unsupported body in fake server");
}

export class FakeTypstServer {
  readonly files = new Map<string, FakeFile>();
  readonly requests: Array<{ method: string; url: string; headers: Record<string, string> }> = [];
  reauth = false;
  failNextStatus: number | null = null;
  private nextId = 100;

  constructor() {
    this.addTextFile("f1", "main.typ", "= Title\n\nHello world\nSecond line\n");
    this.addBlobFile("f2", "fig.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
  }

  addTextFile(id: string, name: string, text: string): FakeFile {
    const file: FakeFile = {
      id,
      name,
      multiplayable: true,
      yjsUpdates: [createInitialYjsUpdate(text)],
      version: 1,
    };
    this.files.set(id, file);
    return file;
  }

  addBlobFile(id: string, name: string, bytes: Uint8Array): FakeFile {
    const file: FakeFile = {
      id,
      name,
      multiplayable: false,
      yjsUpdates: [],
      blob: bytes,
      version: 1,
    };
    this.files.set(id, file);
    return file;
  }

  text(id: string): string {
    const file = this.files.get(id);
    if (!file) throw new Error(`No file ${id}`);
    return decodeYjsText(Y.mergeUpdates(file.yjsUpdates));
  }

  private projectFiles() {
    return [...this.files.values()].map(rawMeta);
  }

  private rawProject(id = "p1", name = "Paper") {
    return {
      id,
      name,
      created: 1700000000000,
      modified: 1700000001000,
      owner: { id: "u1", name: "Ada", avatar: null },
      access: { canWrite: true, canReview: true, canManage: true },
      folder: null,
      previewed: "f1",
      pinnedVersion: "0.15.1",
    };
  }

  async fetch(input: string, init?: RequestInit): Promise<Response> {
    const url = new URL(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries((init?.headers ?? {}) as Record<string, string>)) {
      headers[key] = value;
    }
    this.requests.push({ method, url: url.toString(), headers });
    if (this.failNextStatus !== null) {
      const status = this.failNextStatus;
      this.failNextStatus = null;
      return new Response("failure", { status, headers: { "content-type": "text/plain" } });
    }
    if (this.reauth) {
      return new Response("unauthorized", { status: 401 });
    }

    if (url.pathname === "/v1/graphql") {
      const payload = JSON.parse(String(init?.body ?? "{}")) as {
        query: string;
        variables?: Record<string, unknown>;
      };
      return Response.json(this.graphql(payload.query, payload.variables ?? {}));
    }

    const yjsMatch = /^\/v1\/files\/([^/]+)\/([^/]+)\/yjs$/.exec(url.pathname);
    if (yjsMatch) {
      const file = this.files.get(yjsMatch[2]!);
      if (!file) return new Response("not found", { status: 404 });
      if (method === "GET") {
        return new Response(Y.mergeUpdates(file.yjsUpdates) as BodyInit, {
          headers: { "content-type": "application/octet-stream" },
        });
      }
      if (method === "PUT") {
        const update = await bodyBytes(init?.body);
        file.yjsUpdates.push(update);
        file.version++;
        return new Response(null, { status: 200 });
      }
    }

    const fileMatch = /^\/v1\/files\/([^/]+)\/([^/]+)$/.exec(url.pathname);
    if (fileMatch) {
      const file = this.files.get(fileMatch[2]!);
      if (!file) return new Response("not found", { status: 404 });
      if (method === "GET") {
        return new Response(file.blob as BodyInit, {
          headers: { "content-type": "image/png" },
        });
      }
      if (method === "PUT") {
        file.blob = await bodyBytes(init?.body);
        file.version++;
        return Response.json(rawMeta(file));
      }
    }

    const createMatch = /^\/v1\/files\/([^/]+)$/.exec(url.pathname);
    if (createMatch && method === "POST") {
      const name = url.searchParams.get("name") ?? "untitled";
      const bytes = await bodyBytes(init?.body);
      const id = `f${this.nextId++}`;
      const isText = /\.(typ|bib|toml|txt|md|csv|json|ya?ml)$/i.test(name);
      let file: FakeFile;
      if (isText) {
        file = this.addTextFile(id, name, new TextDecoder().decode(bytes));
      } else {
        file = this.addBlobFile(id, name, bytes);
      }
      return Response.json(rawMeta(file));
    }

    return new Response(`Unexpected ${method} ${url.pathname}`, { status: 500 });
  }

  private graphql(query: string, variables: Record<string, unknown>): unknown {
    if (query.includes("DashboardContent")) {
      return {
        data: {
          user: {
            id: "u1",
            name: "Ada",
            email: { id: "e1", address: "ada@example.com", confirmed: true },
            projects: [this.rawProject()],
            externalProjects: [],
          },
        },
      };
    }
    if (query.includes("ProjectFiles")) {
      const projectId = String(variables.projectId ?? "");
      if (projectId !== "p1") return { data: { project: null } };
      return {
        data: {
          project: {
            ...this.rawProject(),
            files: this.projectFiles(),
            shareLinkReadOnly: null,
            shareLinkReviewOnly: null,
            shareLinkReadWrite: null,
            settings: null,
          },
        },
      };
    }
    if (query.includes("CreateProjectMutation")) {
      const id = `p${this.nextId++}`;
      return {
        data: {
          createProject: this.rawProject(id, String(variables.name ?? "Untitled")),
        },
      };
    }
    if (query.includes("DeleteProjectMutation")) {
      return { data: { deleteProject: true } };
    }
    if (query.includes("UpdatesFileMutation")) {
      const updates = networkingUpdates(variables.updates);
      for (const update of updates) {
        const file = this.files.get(update.id);
        if (file) {
          file.name = update.fileName;
          file.version++;
        }
      }
      return {
        data: {
          updateFiles: updates.map((update) => ({ id: update.id, name: update.fileName })),
        },
      };
    }
    if (query.includes("DeleteFilesMutation")) {
      const ids = Array.isArray(variables.ids) ? variables.ids.map(String) : [];
      for (const id of ids) this.files.delete(id);
      return { data: { deleteFiles: ids } };
    }
    throw new Error(`Unhandled GraphQL query: ${query.slice(0, 80)}`);
  }
}

function networkingUpdates(raw: unknown): Array<{ id: string; fileName: string }> {
  if (!Array.isArray(raw)) return [];
  return raw.map((entry) => {
    const item = entry as { id?: string; fileName?: string };
    return { id: String(item.id ?? ""), fileName: String(item.fileName ?? "") };
  });
}
