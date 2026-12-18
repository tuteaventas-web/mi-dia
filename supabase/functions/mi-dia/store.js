// Almacenamiento en Postgres. `sql` es una conexión de la biblioteca postgres.
// Las actividades se envían como texto: sql.json usaría jsonb y cambiaría el orden de los campos.
const account=r=>r&&{id:r.id,name:r.name,role:r.role,pin:r.pin,pinVersion:Number(r.pin_version),order:r.sort_order,attempts:r.attempts,lockLevel:r.lock_level,lockedUntil:Number(r.locked_until),created:r.created,updated:r.updated};
const columns={name:'name',pin:'pin',pinVersion:'pin_version',updated:'updated',attempts:'attempts',lockLevel:'lock_level',lockedUntil:'locked_until'};
export function postgresStore(sql){
  const update=async(id,fields)=>{const row=Object.fromEntries(Object.entries(fields).map(([k,v])=>[columns[k],v]));await sql`update mi_dia.accounts set ${sql(row)} where id=${id}`;};
  return {
    async listAccounts(){return (await sql`select * from mi_dia.accounts`).map(account);},
    async getAccount(id){return account((await sql`select * from mi_dia.accounts where id=${id}`)[0])||null;},
    async createAccount(a){return (await sql`insert into mi_dia.accounts(id,name,role,pin,pin_version,sort_order,created,updated) values(${a.id},${a.name},${a.role},${a.pin},${a.pinVersion},${a.order},${a.created},${a.updated}) on conflict(id) do nothing returning id`).length===1;},
    updateAccount:update,
    setLock:update,
    async claimPin(id,c){return (await sql`update mi_dia.accounts set pin=${c.pin},pin_version=${c.pinVersion},attempts=0,lock_level=0,locked_until=0,updated=${c.updated} where id=${id} and pin is null returning id`).length===1;},
    async deleteAccount(id){await sql`delete from mi_dia.accounts where id=${id}`;},
    async reserveAttempt(id,time){return account((await sql`update mi_dia.accounts set attempts=attempts+1 where id=${id} and locked_until<=${time} returning *`)[0])||null;},
    async putSession(s){await sql`delete from mi_dia.sessions where ttl<${Math.floor(Date.now()/1000)}`;await sql`insert into mi_dia.sessions(token,account_id,pin_version,ttl) values(${s.token},${s.accountId},${s.pinVersion},${s.ttl})`;},
    async getSession(token){const r=(await sql`select * from mi_dia.sessions where token=${token}`)[0];return r?{accountId:r.account_id,pinVersion:Number(r.pin_version),ttl:Number(r.ttl)}:null;},
    async getData(id){const r=(await sql`select payload,updated from mi_dia.datasets where account_id=${id}`)[0];return r?{data:r.payload,updated:r.updated.toISOString()}:null;},
    async putData(id,data){return (await sql`insert into mi_dia.datasets(account_id,payload) values(${id},${JSON.stringify(data)}::text::json) on conflict(account_id) do update set payload=excluded.payload,updated=now() returning updated`)[0].updated.toISOString();},
    async deleteData(id){await sql`delete from mi_dia.datasets where account_id=${id}`;},
  };
}
