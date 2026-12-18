import {DynamoDBClient} from '@aws-sdk/client-dynamodb';
import {DeleteCommand,DynamoDBDocumentClient,GetCommand,PutCommand,ScanCommand,UpdateCommand} from '@aws-sdk/lib-dynamodb';
import {DeleteObjectCommand,GetObjectCommand,PutObjectCommand,S3Client} from '@aws-sdk/client-s3';

export function awsStore({accounts,sessions,bucket,db=DynamoDBDocumentClient.from(new DynamoDBClient({})),s3=new S3Client({})}){
  const key=id=>`cuentas/${id}.json`;
  const conditional=async run=>{try{return await run();}catch(e){if(e.name==='ConditionalCheckFailedException')return null;throw e;}};
  const update=(id,fields)=>{
    const keys=Object.keys(fields);
    return conditional(()=>db.send(new UpdateCommand({TableName:accounts,Key:{id},ConditionExpression:'attribute_exists(id)',
      UpdateExpression:'SET '+keys.map((_,i)=>`#k${i}=:v${i}`).join(','),
      ExpressionAttributeNames:Object.fromEntries(keys.map((k,i)=>[`#k${i}`,k])),
      ExpressionAttributeValues:Object.fromEntries(keys.map((k,i)=>[`:v${i}`,fields[k]]))})));
  };
  return {
    async listAccounts(){const items=[];let start;do{const r=await db.send(new ScanCommand({TableName:accounts,ConsistentRead:true,ExclusiveStartKey:start}));items.push(...(r.Items||[]));start=r.LastEvaluatedKey;}while(start);return items;},
    async getAccount(id){return (await db.send(new GetCommand({TableName:accounts,Key:{id},ConsistentRead:true}))).Item||null;},
    async createAccount(item){return !!await conditional(()=>db.send(new PutCommand({TableName:accounts,Item:item,ConditionExpression:'attribute_not_exists(id)'})));},
    updateAccount:update,
    setLock:update,
    async deleteAccount(id){await db.send(new DeleteCommand({TableName:accounts,Key:{id}}));},
    async reserveAttempt(id,time){
      const r=await conditional(()=>db.send(new UpdateCommand({TableName:accounts,Key:{id},UpdateExpression:'ADD attempts :one',
        ConditionExpression:'attribute_exists(id) AND (attribute_not_exists(lockedUntil) OR lockedUntil<=:now)',
        ExpressionAttributeValues:{':one':1,':now':time},ReturnValues:'ALL_NEW'})));
      return r?.Attributes||null;
    },
    async putSession(item){await db.send(new PutCommand({TableName:sessions,Item:item}));},
    async getSession(token){return (await db.send(new GetCommand({TableName:sessions,Key:{token},ConsistentRead:true}))).Item||null;},
    async getData(id){
      try{const r=await s3.send(new GetObjectCommand({Bucket:bucket,Key:key(id)}));const saved=JSON.parse(await r.Body.transformToString());return {data:saved.data,updated:saved.updated};}
      catch(e){if(e.name==='NoSuchKey')return null;throw e;}
    },
    async putData(id,data){const updated=new Date().toISOString();await s3.send(new PutObjectCommand({Bucket:bucket,Key:key(id),Body:JSON.stringify({updated,data}),ContentType:'application/json'}));return updated;},
    async deleteData(id){await s3.send(new DeleteObjectCommand({Bucket:bucket,Key:key(id)}));},
  };
}
