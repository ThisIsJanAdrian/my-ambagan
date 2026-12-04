/** Messages on the Room tab, the join form and the confirmation sheets. Edit the wording here. */
export const ROOM = {
  // Toasts and join results
  created: "Room created",
  joined: "Joined the Room",
  alreadyIn: "You are already in this Room",
  joinFailed: "Could not join that Room.",
  renamed: "Room renamed",
  promoted: (username: string) => `${username} is now a Moderator`,
  demoted: "You stepped down as Moderator",
  kicked: (username: string) => `${username} was removed`,
  left: "You left the Room",
  deleted: "Room deleted",

  // Banners when the list was stale
  promoteStale: "That person is no longer a Member, or is already a Moderator. The list has been refreshed.",
  demoteStale: "You are no longer a Moderator. The list has been refreshed.",
  kickStale: "That person is no longer a Member of this Room. The list has been refreshed.",
  kickBlocked: (username: string) => `You can’t remove ${username} yet because they have unsettled Shares.`,
  leaveBlocked: "You can’t leave yet because you currently have unsettled Shares.",

  // Descriptions
  nothingRecorded: (username: string) => `Nothing recorded for ${username} yet.`,
  renameHint: "Leave it blank to show the Room ID instead. Names can repeat, so joining is always by Room ID.",
  lockSoon: "Locking is coming soon",

  // Confirmation sheets
  promoteTitle: (username: string) => `Promote ${username}?`,
  promoteBody: (username: string) => `${username} becomes a Moderator. You cannot undo this yourself: only ${username} can step down, and the only other way to remove a Moderator is to kick them.`,
  demoteTitle: "Step down as Moderator?",
  demoteBody: "You lose your Moderator powers in this Room. Only the Creator can promote you again.",
  kickTitle: (username: string) => `Kick ${username}?`,
  kickBody: (username: string) => `${username} is removed from the Room right away. They can rejoin with the Room ID.`,
  leaveTitle: "Leave this Room?",
  leaveBody: "You stop seeing this Room. You can rejoin with the Room ID.",
  deleteTitle: "Delete this Room?",
  deleteBody: "Everything in it, including the Audit log, is permanently lost for every Member, and any unsettled Shares are lost too. This cannot be undone.",
};
