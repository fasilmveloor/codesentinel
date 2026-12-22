/**
 * Hallucination guard — validates AI comments against the actual diff.
 */

// --- Hallucination Guard: Diff Line Range Extraction ---

export interface HunkRange {
  /** Start line of this hunk in the new (right/b) file (1-based) */
  startLine: number;
  /** End line of this hunk in the new (right/b) file (1-based, inclusive) */
  endLine: number;
}

export interface DiffFileRange {
  filePath: string;
  /** Line numbers in the NEW (right/b) version of the file that are part of the diff */
  addedLines: Set<number>;
  /** Start line of the new file hunk (first @@ line) */
  newFileStartLine: number;
  /** End line of the new file hunk (last relevant line) */
  newFileEndLine: number;
  /** Total lines in the new file hunk */
  newFileLineCount: number;
  /** Individual hunk ranges for precise line validation */
  hunks: HunkRange[];
}

/**
 * Parse a unified diff to extract per-file line ranges for hallucination validation.
 * Returns a map of filePath → DiffFileRange with the actual lines that were changed.
 */
export function extractDiffLineRanges(diff: string): Map<string, DiffFileRange> {
  const ranges = new Map<string, DiffFileRange>();
  const lines = diff.split('\n');
  let currentFile = '';
  let currentRange: DiffFileRange | null = null;
  let newLineCounter = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Match file header: +++ b/path/to/file
    const fileHeader = line.match(/^\+\+\+ b\/(.+)$/);
    if (fileHeader) {
      // Save previous range
      if (currentRange && currentFile) {
        currentRange.newFileEndLine = newLineCounter;
        ranges.set(currentFile, currentRange);
      }
      currentFile = fileHeader[1];
      currentRange = {
        filePath: currentFile,
        addedLines: new Set(),
        newFileStartLine: 0,
        newFileEndLine: 0,
        newFileLineCount: 0,
        hunks: [],
      };
      newLineCounter = 0;
      continue;
    }

    if (!currentRange) continue;

    // Match hunk header: @@ -old_start,old_count +new_start,new_count @@
    const hunkHeader = line.match(/^@@@? -(\d+)(?:,\d+)? \+(\d+)(?:,(\d+))? @@@?/);
    if (hunkHeader) {
      const newStart = parseInt(hunkHeader[2], 10);
      const newCount = hunkHeader[3] ? parseInt(hunkHeader[3], 10) : 1;
      // Save previous hunk's end line before starting a new one
      if (currentRange && currentRange.hunks.length > 0) {
        const lastHunk = currentRange.hunks[currentRange.hunks.length - 1];
        lastHunk.endLine = newLineCounter;
      }
      newLineCounter = newStart - 1; // Lines are 1-based, counter is 0-based before first line
      // Start tracking this hunk's range
      if (currentRange) {
        currentRange.hunks.push({ startLine: newStart, endLine: newStart + newCount - 1 });
        if (currentRange.newFileStartLine === 0) {
          currentRange.newFileStartLine = newStart;
        }
      }
      continue;
    }

    // Track new file line numbers
    if (line.startsWith('+') && !line.startsWith('+++')) {
      newLineCounter++;
      currentRange.addedLines.add(newLineCounter);
      currentRange.newFileLineCount++;
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      // Removed line — don't increment newLineCounter
    } else if (!line.startsWith('\\')) {
      // Context line — increment newLineCounter but don't add to addedLines
      newLineCounter++;
    }
  }

  // Save last range
  if (currentRange && currentFile) {
    currentRange.newFileEndLine = newLineCounter;
    ranges.set(currentFile, currentRange);
  }

  return ranges;
}

// --- Hallucination Guard: Validate Review Comments ---

const VALID_SEVERITIES = new Set(['info', 'warning', 'error', 'critical']);
const VALID_SCORES = new Set(['approve', 'request_changes', 'comment']);

export interface HallucinationValidationResult {
  isValid: boolean;
  warnings: string[];
  /** Comments that passed validation */
  validComments: Array<Record<string, unknown>>;
  /** Comments that were filtered out */
  filteredComments: Array<Record<string, unknown>>;
}

/**
 * Validate parsed review output against the actual diff to detect hallucinations.
 * Checks:
 * 1. Comment filePaths exist in the diff
 * 2. Comment line numbers fall within the actual diff line ranges
 * 3. Severity values are from the valid enum
 * 4. overallScore is from the valid enum
 */
export function validateReviewAgainstDiff(
  parsed: Record<string, unknown>,
  diffRanges: Map<string, DiffFileRange>
): HallucinationValidationResult {
  const warnings: string[] = [];
  const validComments: Array<Record<string, unknown>> = [];
  const filteredComments: Array<Record<string, unknown>> = [];

  // Validate overallScore
  const overallScore = parsed.overallScore as string;
  if (overallScore && !VALID_SCORES.has(overallScore)) {
    warnings.push(`Invalid overallScore "${overallScore}" — defaulting to "comment"`);
    parsed.overallScore = 'comment';
  }

  // Build a lookup for fuzzy file path matching
  const diffFilePaths = new Set(diffRanges.keys());

  const comments = (parsed.comments || []) as Array<Record<string, unknown>>;
  for (const comment of comments) {
    const filePath = (comment.filePath as string) || '';
    const line = comment.line as number | null | undefined;
    const severity = (comment.severity as string) || 'info';
    let commentValid = true;
    const commentWarnings: string[] = [];

    // 1. Validate file path exists in diff
    let matchedPath = filePath;
    let pathFound = diffFilePaths.has(filePath);

    if (!pathFound && filePath) {
      // Try fuzzy matching: check if the diff has a path ending with this file
      for (const diffPath of diffFilePaths) {
        if (diffPath.endsWith(filePath) || filePath.endsWith(diffPath)) {
          matchedPath = diffPath;
          pathFound = true;
          break;
        }
      }
    }

    if (!pathFound && filePath) {
      commentWarnings.push(`File path "${filePath}" not found in diff — possible hallucination`);
      commentValid = false;
    } else if (pathFound && matchedPath !== filePath) {
      // Normalize to the actual diff path
      comment.filePath = matchedPath;
    }

    // 2. Validate line number against actual diff ranges (with hunk-level precision)
    if (line != null && pathFound && matchedPath) {
      const range = diffRanges.get(matchedPath);
      if (range) {
        if (line <= 0) {
          commentWarnings.push(`Line ${line} is invalid (must be positive) — removing line reference`);
          comment.line = null;
        } else if (range.hunks.length > 0) {
          // Hunk-level validation: check if line falls within any actual hunk
          const CONTEXT_TOLERANCE = 2; // Allow ±2 lines of context around each hunk
          let lineInHunk = false;
          for (const hunk of range.hunks) {
            if (line >= hunk.startLine - CONTEXT_TOLERANCE && line <= hunk.endLine + CONTEXT_TOLERANCE) {
              lineInHunk = true;
              break;
            }
          }
          if (!lineInHunk) {
            // Line is NOT within any hunk range (even with tolerance)
            // Check if it's within the overall file bounds but between hunks (gap region)
            const maxPlausibleLine = range.newFileEndLine + CONTEXT_TOLERANCE;
            if (line > maxPlausibleLine) {
              commentWarnings.push(`Line ${line} exceeds diff range (max ${maxPlausibleLine}) for ${matchedPath} — possible hallucination, removing line reference`);
            } else if (line < range.newFileStartLine - CONTEXT_TOLERANCE) {
              commentWarnings.push(`Line ${line} is before the diff range (starts at ${range.newFileStartLine}) for ${matchedPath} — possible hallucination, removing line reference`);
            } else {
              // Line is between hunks (gap region) — plausible file line but not in any changed region
              const hunkSummary = range.hunks.map(h => `${h.startLine}-${h.endLine}`).join(', ');
              commentWarnings.push(`Line ${line} is between diff hunks [${hunkSummary}] for ${matchedPath} — possible hallucination, removing line reference`);
            }
            comment.line = null;
          }
          // If line IS within a hunk (with tolerance), it's valid — even if not an added line
          // Reviewers can legitimately comment on context lines near changes
        } else if (range.newFileEndLine > 0) {
          // Fallback: no hunk data available, use overall file range
          const maxPlausibleLine = range.newFileEndLine + 2;
          if (line > maxPlausibleLine) {
            commentWarnings.push(`Line ${line} exceeds diff range (1-${maxPlausibleLine}) for ${matchedPath} — possible hallucination, removing line reference`);
            comment.line = null;
          } else if (line < range.newFileStartLine - 2) {
            commentWarnings.push(`Line ${line} is before diff range for ${matchedPath} — possible hallucination, removing line reference`);
            comment.line = null;
          }
        }
      }
    }

    // 3. Validate severity
    if (!VALID_SEVERITIES.has(severity)) {
      commentWarnings.push(`Invalid severity "${severity}" — defaulting to "info"`);
      comment.severity = 'info';
    }

    if (commentValid) {
      validComments.push(comment);
    } else {
      filteredComments.push(comment);
    }
    warnings.push(...commentWarnings);
  }

  // If too many comments were filtered, add a warning
  if (filteredComments.length > 0 && validComments.length === 0 && comments.length > 0) {
    warnings.push(`All ${comments.length} comment(s) failed hallucination validation — review may be unreliable`);
    // If ALL comments were filtered, keep them but strip their line numbers
    for (const comment of comments) {
      comment.line = null;
      validComments.push(comment);
    }
  }

  // Update parsed comments to only include valid ones
  parsed.comments = validComments;

  return {
    isValid: filteredComments.length === 0 && warnings.length === 0,
    warnings,
    validComments,
    filteredComments,
  };
}
