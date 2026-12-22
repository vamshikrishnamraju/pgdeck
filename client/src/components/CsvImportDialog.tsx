import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import type { ColumnInfo } from '../types';
import { parseCsvText } from '../utils/analyticsUtils';
import { api } from '../api';

interface CsvImportDialogProps {
  open: boolean;
  onClose: () => void;
  connectionId: string;
  schemaName: string;
  tableName: string;
  columns: ColumnInfo[];
  onImported: () => void;
  onNotify: (msg: string, severity?: 'success' | 'error' | 'info') => void;
}

export const CsvImportDialog: React.FC<CsvImportDialogProps> = ({
  open,
  onClose,
  connectionId,
  schemaName,
  tableName,
  columns,
  onImported,
  onNotify,
}) => {
  const [rawText, setRawText] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [parsedRows, setParsedRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const loadContent = (text: string) => {
    setError(null);
    setRawText(text);
    const trimmed = text.trim();
    if (!trimmed) {
      setHeaders([]);
      setParsedRows([]);
      return;
    }

    try {
      let hdrs: string[] = [];
      let rows: Record<string, string>[] = [];
      if (trimmed.startsWith('[')) {
        const arr = JSON.parse(trimmed) as Record<string, unknown>[];
        if (!Array.isArray(arr) || arr.length === 0) throw new Error('JSON must be a non-empty array of objects');
        hdrs = Array.from(new Set(arr.flatMap((o) => Object.keys(o))));
        rows = arr.map((o) => {
          const rec: Record<string, string> = {};
          hdrs.forEach((h) => (rec[h] = o[h] === null || o[h] === undefined ? '' : typeof o[h] === 'object' ? JSON.stringify(o[h]) : String(o[h])));
          return rec;
        });
      } else {
        const csv = parseCsvText(trimmed);
        hdrs = csv.headers;
        rows = csv.rows;
      }

      const autoMap: Record<string, string> = {};
      hdrs.forEach((h) => {
        const match = columns.find((c) => c.name.toLowerCase() === h.toLowerCase());
        autoMap[h] = match ? match.name : '__skip__';
      });
      setHeaders(hdrs);
      setParsedRows(rows);
      setMapping(autoMap);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse input');
    }
  };

  const handleFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => loadContent(String(reader.result ?? ''));
    reader.readAsText(file);
  };

  const handleImport = async () => {
    setImporting(true);
    setError(null);
    try {
      const payloadRows = parsedRows.map((rawRow) => {
        const out: Record<string, unknown> = {};
        for (const [srcCol, targetCol] of Object.entries(mapping)) {
          if (targetCol === '__skip__') continue;
          const colMeta = columns.find((c) => c.name === targetCol);
          const val = rawRow[srcCol];
          if (val === '' || val === undefined) continue;
          const dt = colMeta?.dataType.toLowerCase() ?? '';
          if (dt === 'boolean') out[targetCol] = val.toLowerCase() === 'true' || val === '1';
          else if (dt.includes('int') || dt.includes('numeric') || dt.includes('real') || dt.includes('double')) out[targetCol] = Number(val);
          else if (dt === 'json' || dt === 'jsonb') out[targetCol] = JSON.parse(val);
          else out[targetCol] = val;
        }
        return out;
      });
      const res = await api.importRows(connectionId, schemaName, tableName, payloadRows);
      onNotify(`Imported ${res.insertedCount} row(s) into ${schemaName}.${tableName}`, 'success');
      onImported();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed (transaction rolled back)');
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog data-testid="csv-import-dialog" open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>
        Import CSV / JSON into <code>{schemaName}.{tableName}</code>
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1.5}>
          <Box
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const file = e.dataTransfer.files?.[0];
              if (file) handleFile(file);
            }}
            sx={{
              p: 2,
              border: '2px dashed',
              borderColor: dragActive ? 'primary.main' : 'divider',
              borderRadius: 1.5,
              textAlign: 'center',
              bgcolor: dragActive ? 'action.selected' : 'action.hover',
            }}
          >
            <UploadFileIcon sx={{ fontSize: 28, color: 'primary.main', mb: 0.5 }} />
            <Typography variant="body2" fontWeight={600}>
              Drag &amp; drop a .csv or .json file here, or paste below
            </Typography>
            <Button component="label" size="small" sx={{ mt: 0.75 }}>
              Browse File
              <input type="file" accept=".csv,.json,text/csv,application/json" hidden onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])} />
            </Button>
          </Box>

          <TextField
            data-testid="csv-import-textarea"
            multiline
            minRows={3}
            maxRows={6}
            placeholder="sku,name,category,price,stock_qty&#10;CSV-01,Test Item,Storage,19.99,5"
            value={rawText}
            onChange={(e) => loadContent(e.target.value)}
            InputProps={{ style: { fontFamily: '"JetBrains Mono", monospace', fontSize: 12 } }}
          />

          {error && <Alert severity="error">{error}</Alert>}

          {headers.length > 0 && (
            <>
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                <Chip label={`${parsedRows.length} rows detected`} color="primary" size="small" />
                {headers.map((h) => (
                  <TextField
                    key={h}
                    select
                    size="small"
                    label={`CSV: ${h}`}
                    value={mapping[h] ?? '__skip__'}
                    onChange={(e) => setMapping((p) => ({ ...p, [h]: e.target.value }))}
                    sx={{ minWidth: 150 }}
                  >
                    <MenuItem value="__skip__">— Skip —</MenuItem>
                    {columns.map((c) => (
                      <MenuItem key={c.name} value={c.name}>
                        {c.name} ({c.dataType})
                      </MenuItem>
                    ))}
                  </TextField>
                ))}
              </Stack>

              <TableContainer sx={{ maxHeight: 190, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                <Table size="small" stickyHeader>
                  <TableHead>
                    <TableRow>
                      {headers.map((h) => (
                        <TableCell key={h} sx={{ fontWeight: 700, fontFamily: '"JetBrains Mono", monospace' }}>
                          {h}
                        </TableCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {parsedRows.slice(0, 5).map((r, i) => (
                      <TableRow key={i}>
                        {headers.map((h) => (
                          <TableCell key={h} sx={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '11.5px' }}>
                            {r[h]}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          data-testid="csv-import-submit"
          variant="contained"
          disabled={importing || parsedRows.length === 0}
          onClick={handleImport}
        >
          {importing ? 'Importing...' : `Import ${parsedRows.length} Row(s)`}
        </Button>
      </DialogActions>
    </Dialog>
  );
};
