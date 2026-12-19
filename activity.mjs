// Read-only counts for a user's own activity and authorized staff work.
// Counts are independent of the capped lists and the messages' read receipts.
export async function activitySummary(db,user,{betaEnabled=false}={}){
 const q=db.query;
 const [personal]=await q(`SELECT
  (SELECT COUNT(*) FROM ry_inquiry_messages WHERE recipient_id=? AND read_at IS NULL) AS inquiry_unread,
  ((SELECT COUNT(*) FROM ry_notifications WHERE recipient_id=? AND read_at IS NULL)
   +(SELECT COUNT(*) FROM ry_inquiry_messages WHERE recipient_id=? AND notice_read_at IS NULL)) AS notice_unread`,user.id,user.id,user.id);
 const result={inquiryUnread:Number(personal.inquiry_unread),noticeUnread:Number(personal.notice_unread),admin:null};
 if(user.admin){
  const [counts]=await q(`SELECT
   (SELECT COUNT(*) FROM ry_reports WHERE status='open') AS reports,
   (SELECT COUNT(*) FROM ry_inquiry_reports WHERE status='open') AS inquiry_reports,
   (SELECT COUNT(*) FROM ry_disputes WHERE status IN ('open','review')) AS disputes,
   (SELECT COUNT(*) FROM ry_account_reviews WHERE status='pending') AS reviews,
   (SELECT COUNT(*) FROM ry_promotions WHERE status='pending') AS promotions,
   (SELECT COUNT(*) FROM ry_memberships WHERE status='pending') AS memberships,
   (SELECT COUNT(*) FROM ry_hub_requests WHERE status='pending') AS hub_pending,
   (SELECT COUNT(*) FROM ry_hub_requests p WHERE p.status='viable'
     AND NOT EXISTS(SELECT 1 FROM ry_warehouse_plans w WHERE w.proposal_id=p.id AND w.status='draft')) AS plans_pending`);
  const pending=betaEnabled?(await q("SELECT COUNT(*) AS n FROM ry_beta_requests WHERE status='pending' AND expires_at>?",Date.now()))[0].n:0;
  result.admin=Object.fromEntries(Object.entries(counts).map(([k,v])=>[k,Number(v)]));
  result.admin.beta_requests=Number(pending);
 }
 return result;
}
export async function readNotice(db,user,id){
 const now=Date.now();
 // Do not disclose whether an ID exists or belongs to another account.
 await db.transaction(async q=>{
  await q('UPDATE ry_notifications SET read_at=? WHERE id=? AND recipient_id=? AND read_at IS NULL',now,id,user.id);
  await q('UPDATE ry_inquiry_messages SET notice_read_at=? WHERE id=? AND recipient_id=? AND notice_read_at IS NULL',now,id,user.id);
 });
 return {ok:true};
}
