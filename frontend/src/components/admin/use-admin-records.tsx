"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

const batch = 100;
export function useAdminRecords<T extends {id:string}>(
  list:(query:string, offset:number, limit:number)=>Promise<T[]>, label:string, resource = "records"
) {
  const sequence = useRef(0);
  const [query, setQuery] = useState("");
  const [records, setRecords] = useState<T[]>([]);
  const [more, setMore] = useState(false);
  const [refreshing, setRefreshing] = useState(true);
  const [failed,setFailed] = useState(false);
  const fetchBatch = useCallback(async (offset:number) => {
    const version = ++sequence.current;
    setRefreshing(true);
    try {
      const rows = await list(query.trim(), offset, batch+1);
      if (version !== sequence.current) return;
      setRecords(prev => {
        const combined = [...(offset ? prev : []), ...rows.slice(0,batch)];
        return Array.from(new Map(combined.map(row=>[row.id,row])).values());
      });
      setMore(rows.length>batch);
      setFailed(false);
    } catch {
      if (version === sequence.current) setFailed(true);
    } finally {
      if (version === sequence.current) setRefreshing(false);
    }
  },[list,query]);
  useEffect(()=>{
    const timer = setTimeout(()=>void fetchBatch(0),query ? 250 : 0);
    return () => clearTimeout(timer);
  },[fetchBatch,query]);
  const refresh = () => fetchBatch(0);
  const searchControl = <div className="relative w-full sm:w-72">
    <Search className="absolute left-3 top-3 size-3.5 text-muted-foreground"/>
    <Input type="search" maxLength={100} placeholder={label} aria-label={label} value={query}
      className="pl-9" onChange={event=>{
        sequence.current++;setRecords([]);setMore(false);setFailed(false);setRefreshing(true);
        setQuery(event.target.value);
      }}/>
  </div>;
  const notice = failed ? <p className="report-alert" role="alert">Couldn’t load {resource}. {records.length ? "Showing previously loaded data." : ""} <button className="underline" onClick={refresh}>Retry</button></p> :
    more ? <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
      Sorting and export cover the {records.length} loaded results.
      <Button variant="outline" disabled={refreshing} onClick={()=>void fetchBatch(records.length)}>Load more</Button>
    </div> : null;
  return {records, refreshing, refresh, searchControl, notice, failed};
}
