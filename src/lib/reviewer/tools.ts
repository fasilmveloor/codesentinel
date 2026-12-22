import { db } from '@/lib/db';
import { FILE_CONTENT_TRUNCATE, GITHUB_API_TIMEOUT } from '@/lib/constants';
import { AGENT_TOOLS } from './prompts';
import type { ToolContext } from './types';

// --- Helper: Get tokens ---

export async function getGitHubToken(installationId?: number): Promise<string | null> {
  try {
    if (installationId) {
      const { getInstallationToken } = await import('../github');
      return await getInstallationToken(installationId);
    }
    const { readConfigValue } = await import('../config-store');
    return (await readConfigValue('github_token')) || null;
  } catch {
    return null;
  }
}

export async function getGitLabToken(): Promise<{ token: string; host: string } | null> {
  try {
    const { readConfigValue } = await import('../config-store');
    const [token, host] = await Promise.all([readConfigValue('gitlab_token'), readConfigValue('gitlab_host')]);
    if (!token) return null;
    return { token, host: host || 'https://gitlab.com' };
  } catch {
    return null;
  }
}

// --- Helper: Escape regex special characters ---

export function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// --- Tool Executor ---

export async function executeTool(
  toolName: string,
  params: Record<string, string>,
  context: ToolContext
): Promise<string> {
  // Security: Validate file paths to prevent traversal attacks
  const validateFilePath = (path: string): string | null => {
    if (!path || path.length === 0) return 'Error: No file path provided.';
    // Block path traversal attempts
    if (path.includes('..') || path.startsWith('/') || path.startsWith('\\')) {
      return `Error: Invalid file path "${path}" — path traversal is not allowed.`;
    }
    // Block null bytes
    if (path.includes('\0')) {
      return 'Error: Invalid file path — null bytes are not allowed.';
    }
    return null;
  };

  switch (toolName) {
    case 'fetch_file': {
      const filePath = params.filePath;
      const ref = params.ref || 'HEAD';

      // Path traversal validation
      const pathError = validateFilePath(filePath);
      if (pathError) return pathError;

      if (context.platform === 'github') {
        const token = await getGitHubToken(context.installationId);
        if (!token) return 'Error: No GitHub authentication configured.';
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), GITHUB_API_TIMEOUT);
          const response = await fetch(
            `https://api.github.com/repos/${context.owner}/${context.repo}/contents/${filePath}?ref=${ref}`,
            {
              headers: {
                Authorization: `Bearer ${token}`,
                Accept: 'application/vnd.github.v3+json',
                'User-Agent': 'CodeSentinel',
              },
              signal: controller.signal,
            }
          );
          clearTimeout(timeoutId);
          if (!response.ok) return `Error: Failed to fetch file (${response.status}).`;
          const data = await response.json();
          if (data.type === 'file' && data.content) {
            const content = Buffer.from(data.content, 'base64').toString('utf-8');
            return content.length > FILE_CONTENT_TRUNCATE
              ? content.substring(0, FILE_CONTENT_TRUNCATE) + '\n... (truncated)'
              : content;
          }
          return 'Error: Not a file or no content available.';
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unknown error';
          if (msg.includes('abort')) return 'Error: Fetch timed out';
          return `Error fetching file: ${msg}`;
        }
      } else {
        const gitlab = await getGitLabToken();
        if (!gitlab) return 'Error: No GitLab authentication configured.';
        try {
          const projectId = encodeURIComponent(`${context.owner}/${context.repo}`);
          const encodedPath = encodeURIComponent(filePath);
          const response = await fetch(
            `${gitlab.host}/api/v4/projects/${projectId}/repository/files/${encodedPath}?ref=${ref}`,
            { headers: { 'PRIVATE-TOKEN': gitlab.token, 'User-Agent': 'CodeSentinel' } }
          );
          if (!response.ok) return `Error: Failed to fetch file (${response.status}).`;
          const data = await response.json();
          if (data.content) {
            const content = Buffer.from(data.content, 'base64').toString('utf-8');
            return content.length > FILE_CONTENT_TRUNCATE
              ? content.substring(0, FILE_CONTENT_TRUNCATE) + '\n... (truncated)'
              : content;
          }
          return 'Error: No content available.';
        } catch (err) {
          return `Error fetching file: ${err instanceof Error ? err.message : 'Unknown error'}`;
        }
      }
    }

    case 'search_pattern': {
      const pattern = params.pattern;
      // ReDoS protection: reject overly complex or long patterns
      if (pattern.length > 200) {
        return 'Pattern too long (max 200 characters). Please use a more specific pattern.';
      }
      // Count quantifiers and alternations — crude complexity heuristic
      const complexityScore = (pattern.match(/[+*?{]/g) || []).length + (pattern.match(/\|/g) || []).length;
      if (complexityScore > 15) {
        return 'Pattern too complex (too many quantifiers/alternations). Simplify to avoid performance issues.';
      }
      try {
        const regex = new RegExp(pattern, 'gm');
        const matches = context.diff.match(regex);
        if (!matches) return 'No matches found for the given pattern.';
        const lines = context.diff.split('\n');
        const matchedLines: string[] = [];
        // Use a separate regex instance for line-by-line testing (stateful with /g flag)
        for (let i = 0; i < lines.length; i++) {
          const lineRegex = new RegExp(pattern);
          if (lineRegex.test(lines[i])) {
            const start = Math.max(0, i - 2);
            const end = Math.min(lines.length - 1, i + 2);
            for (let j = start; j <= end; j++) {
              matchedLines.push(`L${j + 1}: ${lines[j]}`);
            }
            matchedLines.push('---');
          }
        }
        return `Found ${matches.length} match(es):\n${matchedLines.slice(0, 50).join('\n')}`;
      } catch {
        return 'Invalid regex pattern provided.';
      }
    }

    case 'check_tests': {
      const filePath = params.filePath;
      // Path traversal validation
      const checkTestsPathError = validateFilePath(filePath);
      if (checkTestsPathError) return checkTestsPathError;
      const dir = filePath.substring(0, filePath.lastIndexOf('/')) || '.';
      const basename = filePath.substring(filePath.lastIndexOf('/') + 1);
      const ext = basename.includes('.') ? '.' + basename.split('.').pop() : '';
      const nameWithoutExt = ext ? basename.substring(0, basename.length - ext.length) : basename;

      const testPatterns = [
        `${dir}/${nameWithoutExt}.test${ext}`,
        `${dir}/${nameWithoutExt}.spec${ext}`,
        `${dir}/__tests__/${nameWithoutExt}.test${ext}`,
        `${dir}/tests/${nameWithoutExt}.test${ext}`,
      ];

      const found: string[] = [];
      const notFound: string[] = [];

      for (const testPath of testPatterns) {
        try {
          let exists = false;
          if (context.platform === 'github') {
            const token = await getGitHubToken(context.installationId);
            if (token) {
              const resp = await fetch(
                `https://api.github.com/repos/${context.owner}/${context.repo}/contents/${testPath}`,
                { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.v3+json', 'User-Agent': 'CodeSentinel' }, method: 'HEAD' }
              );
              exists = resp.ok;
            }
          } else {
            const gitlab = await getGitLabToken();
            if (gitlab) {
              const projectId = encodeURIComponent(`${context.owner}/${context.repo}`);
              const encodedPath = encodeURIComponent(testPath);
              const resp = await fetch(
                `${gitlab.host}/api/v4/projects/${projectId}/repository/files/${encodedPath}?ref=HEAD`,
                { headers: { 'PRIVATE-TOKEN': gitlab.token, 'User-Agent': 'CodeSentinel' }, method: 'HEAD' }
              );
              exists = resp.ok;
            }
          }
          if (exists) found.push(testPath);
          else notFound.push(testPath);
        } catch {
          notFound.push(testPath);
        }
      }

      if (found.length > 0) {
        return `Test files found for ${filePath}:\n${found.map(t => `  Found: ${t}`).join('\n')}`;
      }
      return `No test files found for ${filePath}. Consider adding tests.`;
    }

    case 'analyze_deps': {
      const filePath = params.filePath;
      // Path traversal validation
      const analyzeDepsPathError = validateFilePath(filePath);
      if (analyzeDepsPathError) return analyzeDepsPathError;
      const diffLines = context.diff.split('\n');
      let inTargetFile = false;
      let fileContent = '';

      for (const line of diffLines) {
        if (line.startsWith('diff --git') || line.startsWith('---') || line.startsWith('+++')) {
          if (line.includes(filePath) || line.includes(filePath.split('/').pop() || '')) {
            inTargetFile = true;
          } else if (inTargetFile) {
            inTargetFile = false;
          }
        }
        if (inTargetFile) fileContent += line + '\n';
      }

      if (!fileContent) {
        const fetchResult = await executeTool('fetch_file', { filePath }, context);
        fileContent = fetchResult;
      }

      const issues: string[] = [];
      const warnings: string[] = [];

      const isManifest = filePath.includes('package.json') ||
        filePath.includes('requirements.txt') ||
        filePath.includes('Cargo.toml') ||
        filePath.includes('go.mod') ||
        filePath.includes('Gemfile') ||
        filePath.includes('pom.xml') ||
        filePath.includes('build.gradle') ||
        fileContent.includes('"dependencies"') ||
        fileContent.includes('"devDependencies"');

      if (isManifest) {
        // Known deprecated / vulnerable packages
        const knownVulnerable: Record<string, string> = {
          'lodash@': '<4.17.21 may have prototype pollution',
          'express@': '<4.17.3 has open redirect vulnerability',
          'moment@': 'Deprecated - consider using date-fns or dayjs',
          'node-sass@': 'Deprecated - use sass (dart-sass) instead',
          'request@': 'Deprecated - use node-fetch or axios',
          'core-js@2': 'core-js@2 is deprecated, use core-js@3',
          'rxjs@5': 'RxJS 5 is outdated, migrate to RxJS 7+',
          'angular@1': 'AngularJS 1.x is EOL, migrate to Angular 14+',
          'jquery@2': 'jQuery 2.x is outdated, upgrade to 3.x',
          'babel-core@': 'babel-core is Babel 6, use @babel/core for Babel 7+',
        };
        for (const [pkg, issue] of Object.entries(knownVulnerable)) {
          if (fileContent.includes(pkg)) issues.push(`${pkg}: ${issue}`);
        }

        // Detect major version jumps in diff lines
        const addedDeps: string[] = [];
        const removedDeps: string[] = [];
        for (const line of diffLines) {
          if (line.startsWith('+') && !line.startsWith('++') && line.includes('"')) {
            addedDeps.push(line);
          }
          if (line.startsWith('-') && !line.startsWith('--') && line.includes('"')) {
            removedDeps.push(line);
          }
        }
        if (addedDeps.length > 0) {
          warnings.push(`${addedDeps.length} new/updated dependenc(ies) added — verify version pinning`);
        }
        if (removedDeps.length > 0 && addedDeps.length === 0) {
          warnings.push(`${removedDeps.length} dependenc(ies) removed — verify no breaking changes for consumers`);
        }
      }

      let result = `Dependency analysis for ${filePath}:`;
      if (issues.length > 0) result += `\n\nIssues:\n${issues.map(i => `  - ${i}`).join('\n')}`;
      if (warnings.length > 0) result += `\n\nWarnings:\n${warnings.map(w => `  - ${w}`).join('\n')}`;
      if (issues.length === 0 && warnings.length === 0) result += '\n\nNo obvious dependency issues found.';
      return result;
    }

    case 'file_relationships': {
      try {
        const diffLines = context.diff.split('\n');
        const changedFiles: string[] = [];

        // Parse changed files from diff headers
        for (const line of diffLines) {
          const match = line.match(/^\+\+\+ b\/(.+)$/);
          if (match) {
            changedFiles.push(match[1]);
          }
        }

        if (changedFiles.length === 0) {
          return 'No changed files found in the diff.';
        }

        // Build import map: for each changed file, find what it imports from other changed files
        const importMap: Record<string, string[]> = {};
        const reverseImportMap: Record<string, string[]> = {};

        // Regex patterns for import/require statements
        const importPatterns = [
          /(?:import|from)\s+['"]([^'"]+)['"]/g,                          // ES imports: import X from 'path' / from 'path'
          /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g,                      // CommonJS: require('path')
          /(?:include|require_relative)\s+['"]([^'"]+)['"]/g,             // Ruby
          /from\s+['"]([^'"]+)['"]\s+import/g,                             // Python-style (reversed)
          /import\s+['"]([^'"]+)['"]/g,                                     // Python: import 'module'
        ];

        let currentFile = '';
        for (const line of diffLines) {
          const fileHeader = line.match(/^\+\+\+ b\/(.+)$/);
          if (fileHeader) {
            currentFile = fileHeader[1];
            if (!importMap[currentFile]) importMap[currentFile] = [];
            continue;
          }

          if (!currentFile || !line.startsWith('+') || line.startsWith('+++')) continue;

          for (const pattern of importPatterns) {
            pattern.lastIndex = 0;
            let importMatch;
            while ((importMatch = pattern.exec(line)) !== null) {
              const importPath = importMatch[1];
              // Resolve relative imports to potential changed files
              if (importPath.startsWith('.')) {
                // Attempt to resolve relative path against current file's directory
                const currentDir = currentFile.substring(0, currentFile.lastIndexOf('/')) || '.';
                const resolved = (currentDir + '/' + importPath).replace(/\/\.\//g, '/').replace(/[^/]+\/\.\.\//g, '');

                // Check if resolved path matches any changed file (with or without extension)
                for (const cf of changedFiles) {
                  const cfNoExt = cf.replace(/\.[^.]+$/, '');
                  if (cf === resolved || cf === resolved + '.ts' || cf === resolved + '.js' ||
                      cf === resolved + '.tsx' || cf === resolved + '.jsx' ||
                      cf === resolved + '.py' || cf === resolved + '.rb' ||
                      cfNoExt === resolved) {
                    if (!importMap[currentFile].includes(cf)) {
                      importMap[currentFile].push(cf);
                    }
                    if (!reverseImportMap[cf]) reverseImportMap[cf] = [];
                    if (!reverseImportMap[cf].includes(currentFile)) {
                      reverseImportMap[cf].push(currentFile);
                    }
                  }
                }
              }
            }
          }
        }

        // Identify clusters using simple connected-components
        const visited = new Set<string>();
        const clusters: string[][] = [];
        for (const file of changedFiles) {
          if (visited.has(file)) continue;
          const cluster: string[] = [];
          const queue = [file];
          while (queue.length > 0) {
            const current = queue.shift();
            if (!current) continue;
            if (visited.has(current)) continue;
            visited.add(current);
            cluster.push(current);
            const neighbors = [...(importMap[current] || []), ...(reverseImportMap[current] || [])];
            for (const neighbor of neighbors) {
              if (!visited.has(neighbor)) queue.push(neighbor);
            }
          }
          if (cluster.length > 1) clusters.push(cluster);
        }

        // Build result
        let result = `File relationship analysis for ${changedFiles.length} changed file(s):\n\n`;

        if (clusters.length > 0) {
          result += `Changed files form ${clusters.length} cluster(s) of coupled files:\n`;
          for (const [i, cluster] of clusters.entries()) {
            result += `  Cluster ${i + 1}: ${cluster.join(', ')}\n`;
          }
        } else {
          result += 'Changed files form no significant clusters (files are independent).\n';
        }

        result += '\nImport relationships:\n';
        let hasRelationships = false;
        for (const [file, deps] of Object.entries(importMap)) {
          if (deps.length > 0) {
            hasRelationships = true;
            result += `  ${file} imports: ${deps.join(', ')}\n`;
          }
        }
        if (!hasRelationships) result += '  No import relationships detected among changed files.\n';

        // Blast radius
        result += '\nBlast radius (files imported by most other changed files):\n';
        const blastRadius = Object.entries(reverseImportMap)
          .sort((a, b) => b[1].length - a[1].length);
        if (blastRadius.length > 0) {
          for (const [file, importers] of blastRadius) {
            result += `  ${file} is imported by ${importers.length} other changed file(s): ${importers.join(', ')}${importers.length >= 2 ? ' (high blast radius)' : ''}\n`;
          }
        } else {
          result += '  No high blast radius files detected.\n';
        }

        return result;
      } catch (err) {
        return `Error analyzing file relationships: ${err instanceof Error ? err.message : 'Unknown error'}`;
      }
    }

    case 'historical_context': {
      try {
        if (!context.repositoryId) {
          return 'No repository ID available — cannot fetch historical context.';
        }

        const pastReviews = await db.review.findMany({
          where: { repositoryId: context.repositoryId, status: 'completed' },
          orderBy: { createdAt: 'desc' },
          take: 10,
          include: { comments: true },
        });

        if (pastReviews.length === 0) {
          return 'No previous reviews found for this repository.';
        }

        let result = `Historical context: ${pastReviews.length} previous review(s) for this repository:\n\n`;

        // Score distribution
        const scoreCounts: Record<string, number> = {};
        for (const review of pastReviews) {
          const score = review.overallScore || 'unknown';
          scoreCounts[score] = (scoreCounts[score] || 0) + 1;
        }
        result += `Previous review scores: ${Object.entries(scoreCounts).map(([k, v]) => `${k}: ${v}`).join(', ')}\n\n`;

        // Common issue patterns (severity + file frequency)
        const issuePatterns: Record<string, number> = {};
        const fileIssueFrequency: Record<string, number> = {};
        for (const review of pastReviews) {
          for (const comment of review.comments) {
            const key = `${comment.severity || 'info'}`;
            issuePatterns[key] = (issuePatterns[key] || 0) + 1;
            if (comment.filePath) {
              fileIssueFrequency[comment.filePath] = (fileIssueFrequency[comment.filePath] || 0) + 1;
            }
          }
        }

        result += `Issue severity distribution:\n${Object.entries(issuePatterns).map(([k, v]) => `  ${k}: ${v}`).join('\n')}\n\n`;

        // Files with most issues
        const frequentFiles = Object.entries(fileIssueFrequency)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5);
        if (frequentFiles.length > 0) {
          result += `Files with frequent issues:\n${frequentFiles.map(([f, c]) => `  ${f}: ${c} issue(s)`).join('\n')}\n\n`;
        }

        // Recent review summaries
        result += 'Recent reviews:\n';
        for (const review of pastReviews.slice(0, 5)) {
          result += `  PR #${review.prNumber} "${review.prTitle}" → ${review.overallScore || 'unknown'} (${review.comments.length} comment(s)) — ${review.createdAt.toISOString().split('T')[0]}\n`;
          if (review.summary) {
            result += `    Summary: ${review.summary.substring(0, 150)}${review.summary.length > 150 ? '...' : ''}\n`;
          }
        }

        return result;
      } catch (err) {
        return `Error fetching historical context: ${err instanceof Error ? err.message : 'Unknown error'}`;
      }
    }

    case 'symbol_search': {
      const symbol = params.symbol;
      if (!symbol) return 'Error: No symbol name provided.';

      try {
        const diffLines = context.diff.split('\n');
        let currentFile = '';
        const definitions: Array<{ file: string; line: number; snippet: string; type: string }> = [];
        const usages: Array<{ file: string; line: number; snippet: string }> = [];

        // Regex patterns for symbol definitions
        const definitionPatterns = [
          { type: 'function', regex: new RegExp(`(?:export\s+)?(?:async\s+)?function\s+${escapeRegex(symbol)}\\b`) },
          { type: 'const/let/var', regex: new RegExp(`(?:export\s+)?(?:const|let|var)\s+${escapeRegex(symbol)}\\s*=`) },
          { type: 'class', regex: new RegExp(`(?:export\s+)?(?:default\s+)?class\s+${escapeRegex(symbol)}\\b`) },
          { type: 'interface', regex: new RegExp(`(?:export\s+)?interface\s+${escapeRegex(symbol)}\\b`) },
          { type: 'type', regex: new RegExp(`(?:export\s+)?type\s+${escapeRegex(symbol)}\\b`) },
          { type: 'def', regex: new RegExp(`def\s+${escapeRegex(symbol)}\\b`) },
          { type: 'class (Python)', regex: new RegExp(`class\s+${escapeRegex(symbol)}\\b`) },
          { type: 'method', regex: new RegExp(`${escapeRegex(symbol)}\\s*\\(\\s*\\)\\s*{`) },
          { type: 'arrow function', regex: new RegExp(`(?:export\s+)?(?:const|let|var)\s+${escapeRegex(symbol)}\\s*=\\s*(?:async\s+)?\\(`) },
        ];

        // Usage pattern — symbol referenced but not defined
        const usageRegex = new RegExp(`\\b${escapeRegex(symbol)}\\b`);

        let lineNumber = 0;
        for (const line of diffLines) {
          lineNumber++;
          const fileHeader = line.match(/^\+\+\+ b\/(.+)$/);
          if (fileHeader) {
            currentFile = fileHeader[1];
            continue;
          }
          if (!currentFile) continue;
          // Only consider added lines for definitions and usages
          if (!line.startsWith('+') || line.startsWith('+++')) continue;

          // Check for definitions
          let isDefinition = false;
          for (const { type, regex } of definitionPatterns) {
            if (regex.test(line)) {
              definitions.push({
                file: currentFile,
                line: lineNumber,
                snippet: line.substring(0, 120).trim(),
                type,
              });
              isDefinition = true;
              break;
            }
          }

          // Check for usages (if not a definition)
          if (!isDefinition && usageRegex.test(line)) {
            usages.push({
              file: currentFile,
              line: lineNumber,
              snippet: line.substring(0, 120).trim(),
            });
          }
        }

        if (definitions.length === 0 && usages.length === 0) {
          return `Symbol "${symbol}" not found in the diff.`;
        }

        let result = `Symbol search for "${symbol}":\n\n`;

        if (definitions.length > 0) {
          result += 'Definitions:\n';
          for (const def of definitions) {
            result += `  [${def.type}] ${def.file} (line ~${def.line}): ${def.snippet}\n`;
          }
          result += '\n';
        }

        if (usages.length > 0) {
          result += 'Usages/References:\n';
          // Group usages by file
          const usagesByFile: Record<string, Array<{ line: number; snippet: string }>> = {};
          for (const usage of usages) {
            if (!usagesByFile[usage.file]) usagesByFile[usage.file] = [];
            usagesByFile[usage.file].push(usage);
          }
          for (const [file, fileUsages] of Object.entries(usagesByFile)) {
            result += `  ${file}: ${fileUsages.length} reference(s)\n`;
            for (const u of fileUsages.slice(0, 3)) {
              result += `    Line ~${u.line}: ${u.snippet}\n`;
            }
            if (fileUsages.length > 3) {
              result += `    ... and ${fileUsages.length - 3} more\n`;
            }
          }
          result += '\n';
        }

        // Summary
        const defFiles = [...new Set(definitions.map(d => d.file))];
        const usageFiles = [...new Set(usages.map(u => u.file))];
        if (defFiles.length > 0 && usageFiles.length > 0) {
          result += `Summary: Symbol "${symbol}" is defined in ${defFiles.join(', ')} and referenced in ${usageFiles.join(', ')}`;
        } else if (defFiles.length > 0) {
          result += `Summary: Symbol "${symbol}" is defined in ${defFiles.join(', ')} with no other references in the diff.`;
        } else {
          result += `Summary: Symbol "${symbol}" is referenced in ${usageFiles.join(', ')} but not defined in the diff.`;
        }

        return result;
      } catch (err) {
        return `Error searching for symbol: ${err instanceof Error ? err.message : 'Unknown error'}`;
      }
    }

    case 'architectural_impact': {
      try {
        const diffLines = context.diff.split('\n');
        const changedFiles: string[] = [];
        const fileChangeSizes: Record<string, number> = {};

        // Parse changed files and count lines changed
        let currentFile = '';
        for (const line of diffLines) {
          const fileHeader = line.match(/^\+\+\+ b\/(.+)$/);
          if (fileHeader) {
            currentFile = fileHeader[1];
            changedFiles.push(currentFile);
            fileChangeSizes[currentFile] = 0;
            continue;
          }
          if (currentFile && (line.startsWith('+') || line.startsWith('-')) && !line.startsWith('+++') && !line.startsWith('---')) {
            fileChangeSizes[currentFile] = (fileChangeSizes[currentFile] || 0) + 1;
          }
        }

        if (changedFiles.length === 0) {
          return 'No changed files found in the diff.';
        }

        // Architectural layer classification
        type Layer = 'config' | 'ui' | 'api' | 'lib' | 'db' | 'test' | 'docs' | 'build' | 'unknown';
        const layerPatterns: Record<Layer, RegExp> = {
          config: /\/?(?:\.env|config|settings|constants|\.rc|\.config)\b/i,
          ui: /\/?(?:components?|pages?|views?|layouts?|styles?|css|scss|ui)\b/i,
          api: /\/?(?:api|routes?|controllers?|endpoints?|handlers?|middleware)\b/i,
          lib: /\/?(?:lib|utils?|services?|helpers?|core|shared|modules?)\b/i,
          db: /\/?(?:db|database|models?|schema|prisma|migrations?|repositories?)\b/i,
          test: /\/?(?:test|spec|__tests__|fixtures?|mocks?)\b/i,
          docs: /\/?(?:docs?|readme|changelog|\.md|\.txt)\b/i,
          build: /\/?(?:build|scripts?|webpack|vite|rollup|esbuild|Makefile|Dockerfile|docker-compose)\b/i,
          unknown: /.*/,
        };

        const layerCounts: Record<Layer, number> = { config: 0, ui: 0, api: 0, lib: 0, db: 0, test: 0, docs: 0, build: 0, unknown: 0 };
        const fileLayers: Record<string, Layer> = {};

        for (const file of changedFiles) {
          let matched = false;
          for (const [layer, pattern] of Object.entries(layerPatterns)) {
            if (layer === 'unknown') continue;
            if (pattern.test(file)) {
              fileLayers[file] = layer as Layer;
              layerCounts[layer as Layer]++;
              matched = true;
              break;
            }
          }
          if (!matched) {
            fileLayers[file] = 'unknown';
            layerCounts.unknown++;
          }
        }

        // Calculate impact metrics
        const layersAffected = Object.entries(layerCounts).filter(([, c]) => c > 0).length;
        const totalChanges = Object.values(fileChangeSizes).reduce((a, b) => a + b, 0);
        const maxSingleFileChanges = Math.max(...Object.values(fileChangeSizes));

        // Cross-layer coupling: count files that import across architectural boundaries
        const crossLayerImports: string[] = [];
        const importRegex = /(?:import|from|require)\s+['"]([^'"]+)['"]/g;
        let currentFileForImport = '';
        for (const line of diffLines) {
          const fileHeader = line.match(/^\+\+\+ b\/(.+)$/);
          if (fileHeader) {
            currentFileForImport = fileHeader[1];
            continue;
          }
          if (!currentFileForImport || !line.startsWith('+') || line.startsWith('+++')) continue;
          importRegex.lastIndex = 0;
          let importMatch;
          while ((importMatch = importRegex.exec(line)) !== null) {
            const importPath = importMatch[1];
            if (!importPath.startsWith('.')) continue; // Only check relative imports
            // Check if this import crosses a layer boundary
            const sourceLayer = fileLayers[currentFileForImport];
            for (const [file, layer] of Object.entries(fileLayers)) {
              if (file !== currentFileForImport && layer !== sourceLayer) {
                const resolved = (currentFileForImport.substring(0, currentFileForImport.lastIndexOf('/')) + '/' + importPath)
                  .replace(/\/\.\//g, '/').replace(/[^/]+\/\.\.\//g, '');
                if (file.startsWith(resolved) || resolved.startsWith(file.replace(/\.[^.]+$/, ''))) {
                  crossLayerImports.push(`${currentFileForImport} (${sourceLayer}) → ${file} (${layer})`);
                  break;
                }
              }
            }
          }
        }

        // Risk scoring (0-10)
        let riskScore = 0;
        // More layers affected = higher risk
        riskScore += Math.min(layersAffected * 1.5, 4);
        // Large changes in a single file = higher risk
        if (maxSingleFileChanges > 100) riskScore += 2;
        else if (maxSingleFileChanges > 50) riskScore += 1;
        // Cross-layer coupling = higher risk
        riskScore += Math.min(crossLayerImports.length * 1, 2);
        // No test changes when lib/api changes = higher risk
        if ((layerCounts.lib > 0 || layerCounts.api > 0) && layerCounts.test === 0) riskScore += 1;
        // DB schema changes = higher risk
        if (layerCounts.db > 0) riskScore += 1;
        riskScore = Math.min(Math.round(riskScore), 10);

        // Build result
        const riskLevel = riskScore >= 7 ? 'HIGH' : riskScore >= 4 ? 'MEDIUM' : 'LOW';

        let result = `Architectural Impact Assessment\n\n`;
        result += `Risk Score: ${riskScore}/10 (${riskLevel} RISK)\n\n`;
        result += `Layers Affected: ${layersAffected} out of ${Object.keys(layerPatterns).length - 1} possible\n`;
        result += `Layer Distribution:\n`;
        for (const [layer, count] of Object.entries(layerCounts)) {
          if (count > 0) result += `  ${layer}: ${count} file(s)\n`;
        }

        result += `\nChange Metrics:\n`;
        result += `  Total changed lines: ${totalChanges}\n`;
        result += `  Largest single file change: ${maxSingleFileChanges} lines\n`;
        result += `  Files changed: ${changedFiles.length}\n`;

        if (crossLayerImports.length > 0) {
          result += `\nCross-Layer Coupling (${crossLayerImports.length} boundary crossing(s)):\n`;
          for (const imp of crossLayerImports.slice(0, 10)) {
            result += `  ${imp}\n`;
          }
          if (crossLayerImports.length > 10) {
            result += `  ... and ${crossLayerImports.length - 10} more\n`;
          }
        }

        // Specific risk indicators
        const riskIndicators: string[] = [];
        if (layerCounts.db > 0 && layerCounts.test === 0) riskIndicators.push('Database layer changes without test coverage');
        if (layerCounts.api > 0 && layerCounts.test === 0) riskIndicators.push('API layer changes without test coverage');
        if (crossLayerImports.length > 3) riskIndicators.push('High cross-layer coupling — changes may propagate far');
        if (maxSingleFileChanges > 100) riskIndicators.push('Very large single-file change — consider splitting');
        if (layersAffected >= 4) riskIndicators.push('Many architectural layers affected — broad impact');

        if (riskIndicators.length > 0) {
          result += `\nRisk Indicators:\n`;
          for (const indicator of riskIndicators) {
            result += `  ⚠ ${indicator}\n`;
          }
        }

        // Files by layer with change sizes
        result += `\nFiles by Layer:\n`;
        for (const [layer, _pattern] of Object.entries(layerPatterns)) {
          if (layer === 'unknown') continue;
          const layerFiles = changedFiles.filter(f => fileLayers[f] === layer);
          if (layerFiles.length > 0) {
            result += `  [${layer}]\n`;
            for (const f of layerFiles) {
              result += `    ${f} (${fileChangeSizes[f] || 0} lines changed)\n`;
            }
          }
        }

        return result;
      } catch (err) {
        return `Error analyzing architectural impact: ${err instanceof Error ? err.message : 'Unknown error'}`;
      }
    }

    default:
      return `Unknown tool: ${toolName}. Available: ${AGENT_TOOLS.map(t => t.name).join(', ')}`;
  }
}
