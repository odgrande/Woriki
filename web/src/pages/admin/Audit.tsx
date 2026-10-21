import { useState } from 'react';
import { api } from '../../lib/admin';
import { AuditList } from './Stores';
import { Err, Head, Pager, Panel, useFlash, useLoad } from './ui';

export default function Audit() {
  const [offset, setOffset] = useState(0);
  const log = useLoad(() => api.audit(offset), [offset]);
  const [flash, say] = useFlash();
  return (
    <>
      <Head title="Audit log" sub="Every change made from Woriki Control: who, what, when and why. Undo puts back exactly what was there, if nothing has changed it since." />
      {log.error && <Err>{log.error}</Err>}
      <Panel title="All changes">
        <AuditList rows={log.data ?? []} onChanged={() => log.reload()} say={say} />
      </Panel>
      <Pager offset={offset} total={Number(log.data?.[0]?.total ?? 0)} size={100} onPage={setOffset} />
      {flash}
    </>
  );
}
