(define (problem plan_12)
  (:domain domain_12)

  (:objects
    t1 t2 t3 - task
    s1 s2 - student
    sp1 sp2 - sprint
  )

  (:init
    (= (sprints-number) 0)
    
    (free s1)
    (free s2)
    (= (student-velocity s1) 7)
    (= (student-velocity s2) 10)
    (= (remaining-student-availability s1) 0)
    (= (remaining-student-availability s2) 0)

    (= (task-cost t1) 7)
    (= (task-cost t2) 5)
    (= (task-cost t3) 5)

    (is_predecessor t1 t2)
    (is_predecessor t1 t3)

  )

  (:goal
    (and
      (completed t1)
      (completed t2)
      (completed t3)
    )
  )

  (:metric minimize (sprints-number))
)
