import { TasksView } from '@/components/tasks-view';

export default function AllTasks() {
  return <TasksView initialScope="team" showHeader={false} />;
}
