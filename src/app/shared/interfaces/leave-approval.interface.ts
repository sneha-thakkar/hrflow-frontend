export interface LeaveApproval {
  id: string;
  leaveRequestId: string;
  approverEmployeeId: string;
  action: 'approved' | 'rejected' | 'cancelled';
  comments: string;
  actionDate: Date;
}
